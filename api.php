<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const ALLOWED_KEYS = [
    'km-profile', 'km-drafts', 'km-exams', 'km-submissions',
    'km-active-draft', 'km-last-exam',
];

function respond(int $status, array $payload): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function database(): PDO
{
    $directory = __DIR__ . '/data';
    if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
        respond(500, ['error' => 'امکان ساخت پوشه داده وجود ندارد.']);
    }
    $pdo = new PDO('sqlite:' . $directory . '/exam-maker.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA journal_mode = WAL');
    $pdo->exec('PRAGMA busy_timeout = 5000');
    $pdo->exec('CREATE TABLE IF NOT EXISTS app_state (
        state_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )');
    return $pdo;
}

function requestBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > 5_000_000) {
        respond(413, ['error' => 'حجم درخواست بیش از حد مجاز است.']);
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) respond(400, ['error' => 'بدنه درخواست معتبر نیست.']);
    return $data;
}

try {
    $pdo = database();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $state = [];
        foreach ($pdo->query('SELECT state_key, value_json FROM app_state') as $row) {
            $state[$row['state_key']] = json_decode($row['value_json'], true);
        }
        echo json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    if ($method === 'POST') {
        $body = requestBody();
        $key = $body['key'] ?? null;
        if (!is_string($key) || !in_array($key, ALLOWED_KEYS, true) || !array_key_exists('value', $body)) {
            respond(422, ['error' => 'کلید یا مقدار ارسالی معتبر نیست.']);
        }
        $value = json_encode($body['value'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $statement = $pdo->prepare('INSERT INTO app_state (state_key, value_json, updated_at)
            VALUES (:key, :value, CURRENT_TIMESTAMP)
            ON CONFLICT(state_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP');
        $statement->execute([':key' => $key, ':value' => $value]);
        respond(200, ['saved' => true]);
    }

    if ($method === 'DELETE') {
        $body = requestBody();
        $key = $body['key'] ?? null;
        if (!is_string($key) || !in_array($key, ALLOWED_KEYS, true)) {
            respond(422, ['error' => 'کلید ارسالی معتبر نیست.']);
        }
        $statement = $pdo->prepare('DELETE FROM app_state WHERE state_key = :key');
        $statement->execute([':key' => $key]);
        respond(200, ['deleted' => true]);
    }

    header('Allow: GET, POST, DELETE');
    respond(405, ['error' => 'متد درخواست پشتیبانی نمی‌شود.']);
} catch (Throwable $error) {
    error_log($error->getMessage());
    respond(500, ['error' => 'خطای داخلی سرور.']);
}
