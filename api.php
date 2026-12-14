<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const ALLOWED_KEYS = [
    'km-drafts', 'km-exams',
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

/** Read legacy state, which stores JSON strings inside JSON. */
function stateMap(PDO $pdo, string $key): array
{
    $query = $pdo->prepare('SELECT value_json FROM app_state WHERE state_key = ?');
    $query->execute([$key]);
    $value = json_decode($query->fetchColumn() ?: '{}', true, 512, JSON_THROW_ON_ERROR);
    return is_string($value) ? json_decode($value, true, 512, JSON_THROW_ON_ERROR) : $value;
}

function recordSubmission(PDO $pdo, mixed $input): never
{
    $examId = $input['examId'] ?? null;
    $id = $input['id'] ?? null;
    $name = $input['name'] ?? null;
    $answers = $input['answers'] ?? null;
    if (!is_string($examId) || !preg_match('/^exam-[a-z0-9-]{1,80}$/D', $examId)
        || !is_string($id) || !preg_match('/^sub-[a-z0-9-]{1,80}$/D', $id)
        || !is_string($name) || !preg_match('/\A.{1,100}\z/u', $name) || !preg_match('/\p{L}/u', $name)
        || !is_array($answers) || !array_is_list($answers) || !is_int($input['elapsedSeconds'] ?? null)
        || $input['elapsedSeconds'] < 1 || !is_bool($input['timedOut'] ?? null)) {
        respond(422, ['error' => 'اطلاعات پاسخ معتبر نیست.']);
    }
    $exam = stateMap($pdo, 'km-exams')[$examId] ?? null;
    if (!$exam || !$answers || count($exam['questions']) !== count($answers)) {
        respond(409, ['error' => 'آزمون یافت نشد یا تغییر کرده است.']);
    }
    $correct = $score = $total = 0;
    foreach ($exam['questions'] as $i => $question) {
        $answer = $answers[$i];
        $choice = $question['type'] === 'choice';
        if ($choice ? ($answer !== null && (!is_int($answer) || !isset($question['options'][$answer]))) : !is_string($answer)) {
            respond(422, ['error' => 'پاسخ معتبر نیست.']);
        }
        $points = ($exam['scoreEnabled'] ?? true) ? (float)($question['score'] ?? 0) : 0;
        $total += $points;
        if ($choice && $answer !== null && $answer === $question['correct']) {
            $correct++;
            $score += $points;
        }
    }
    $row = [
        'id' => $id, 'examId' => $examId, 'name' => trim($name), 'answers' => $answers,
        'correctCount' => $correct, 'score' => $score, 'total' => $total,
        'passed' => isset($exam['passThreshold']) ? $correct >= $exam['passThreshold'] : null,
        'elapsedSeconds' => $input['elapsedSeconds'], 'timedOut' => $input['timedOut'],
        'submittedAt' => gmdate('c'),
    ];
    // Serialize the read-modify-write across simultaneous student submissions.
    $pdo->exec('BEGIN IMMEDIATE');
    $all = stateMap($pdo, 'km-submissions');
    if (!in_array($id, array_column($all[$examId] ?? [], 'id'), true)) {
        $all[$examId][] = $row;
        $write = $pdo->prepare("INSERT INTO app_state (state_key, value_json) VALUES ('km-submissions', ?)
            ON CONFLICT(state_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP");
        $write->execute([json_encode($all, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)]);
    }
    $pdo->exec('COMMIT');
    respond(200, ['saved' => true]);
}

try {
    $pdo = database();
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $state = [];
        foreach ($pdo->query('SELECT state_key, value_json FROM app_state') as $row) {
            if ($row['state_key'] === 'km-profile') continue;
            $state[$row['state_key']] = json_decode($row['value_json'], true);
        }
        echo json_encode($state, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    if ($method === 'POST') {
        $body = requestBody();
        if (isset($body['submission'])) recordSubmission($pdo, $body['submission']);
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
