<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

const EXAM_ID_CHARS = '23456789abcdefghjkmnpqrstuvwxyz';
const EXAM_ID_LENGTH = 6;
const MAX_REQUEST_BYTES = 5_000_000;
const DRAFT_KEY = 'km-draft';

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
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('CREATE TABLE IF NOT EXISTS app_state (
        state_key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS exams (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT \'\',
        duration_minutes INTEGER NOT NULL,
        start_at INTEGER,
        questions_json TEXT NOT NULL,
        question_count INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
    )');
    $pdo->exec('CREATE TABLE IF NOT EXISTS attempts (
        exam_id TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        submitted_at INTEGER,
        answers_json TEXT,
        correct_count INTEGER,
        timed_out INTEGER NOT NULL DEFAULT 0,
        elapsed_seconds INTEGER,
        PRIMARY KEY (exam_id, ip_hash)
    )');
    $pdo->exec('CREATE INDEX IF NOT EXISTS idx_attempts_exam_submitted ON attempts (exam_id, submitted_at)');
    return $pdo;
}

function nowMs(): int
{
    return (int) round(microtime(true) * 1000);
}

function faDigits(int|string $value): string
{
    return strtr((string) $value, [
        '0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴',
        '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹',
    ]);
}

function lengthBetween(string $value, int $min, int $max): bool
{
    $length = preg_match_all('/./us', $value);
    return $length !== false && $length >= $min && $length <= $max;
}

function requestBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || strlen($raw) > MAX_REQUEST_BYTES) {
        respond(413, ['error' => 'حجم درخواست بیش از حد مجاز است.']);
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        respond(400, ['error' => 'بدنه درخواست معتبر نیست.']);
    }
    return $data;
}

function normalizeExamId(mixed $value): ?string
{
    if (!is_string($value)) {
        return null;
    }
    $id = strtolower(trim($value));
    if (strlen($id) !== EXAM_ID_LENGTH) {
        return null;
    }
    for ($index = 0; $index < EXAM_ID_LENGTH; $index++) {
        if (!str_contains(EXAM_ID_CHARS, $id[$index])) {
            return null;
        }
    }
    return $id;
}

function generateExamId(): string
{
    $id = '';
    $lastIndex = strlen(EXAM_ID_CHARS) - 1;
    for ($index = 0; $index < EXAM_ID_LENGTH; $index++) {
        $id .= EXAM_ID_CHARS[random_int(0, $lastIndex)];
    }
    return $id;
}

function isPrivateAddress(string $ip): bool
{
    return $ip === '::1'
        || filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
}

function clientIpHash(): string
{
    $remote = trim((string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'));
    // The one-attempt-per-IP rule is only trustworthy when the IP comes from the
    // direct connection. Behind a reverse proxy, set KM_TRUST_PROXY=1 so the
    // forwarded client address is used instead of the proxy's loopback address.
    $trustProxy = getenv('KM_TRUST_PROXY') === '1' || getenv('KM_TRUST_PROXY') === 'true';
    if ($trustProxy && isPrivateAddress($remote)) {
        $forwarded = (string) ($_SERVER['HTTP_X_FORWARDED_FOR'] ?? '');
        $candidate = trim(explode(',', $forwarded)[0] ?? '');
        if ($candidate !== '' && filter_var($candidate, FILTER_VALIDATE_IP)) {
            $remote = $candidate;
        }
    }
    return hash('sha256', 'km-client:' . $remote);
}

function loadExam(PDO $pdo, string $id): ?array
{
    $statement = $pdo->prepare('SELECT * FROM exams WHERE id = ?');
    $statement->execute([$id]);
    $row = $statement->fetch();
    if (!$row) {
        return null;
    }
    $questions = json_decode($row['questions_json'], true, 512, JSON_THROW_ON_ERROR);
    return [
        'id' => $row['id'],
        'title' => $row['title'],
        'description' => $row['description'],
        'duration' => (int) $row['duration_minutes'],
        'start_at' => $row['start_at'] !== null ? (int) $row['start_at'] : null,
        'questions' => is_array($questions) ? $questions : [],
        'question_count' => (int) $row['question_count'],
        'created_at' => (int) $row['created_at'],
        'updated_at' => (int) $row['updated_at'],
    ];
}

function requireStudentName(mixed $value): string
{
    $name = is_string($value) ? trim($value) : '';
    if (!lengthBetween($name, 1, 100) || !preg_match('/\p{L}/u', $name)) {
        respond(422, ['error' => 'نام و نام خانوادگی را وارد کنید.']);
    }
    return $name;
}

function validateExamPayload(array $body): array
{
    $title = is_string($body['title'] ?? null) ? trim($body['title']) : '';
    if (!lengthBetween($title, 1, 150)) {
        respond(422, ['error' => 'عنوان آزمون را وارد کنید.']);
    }

    $description = $body['description'] ?? '';
    if (!is_string($description)) {
        respond(422, ['error' => 'توضیحات آزمون معتبر نیست.']);
    }
    $description = trim($description);
    if (!lengthBetween($description, 0, 5000)) {
        respond(422, ['error' => 'توضیحات آزمون طولانی‌تر از حد مجاز است.']);
    }

    $duration = $body['duration'] ?? null;
    if (!is_int($duration) || $duration < 1 || $duration > 1440) {
        respond(422, ['error' => 'مدت آزمون باید بین ۱ تا ۱۴۴۰ دقیقه باشد.']);
    }

    $startAt = $body['startAt'] ?? null;
    if ($startAt !== null) {
        if (!is_int($startAt) || $startAt < 946684800000 || $startAt > 4102444800000) {
            respond(422, ['error' => 'زمان شروع آزمون معتبر نیست.']);
        }
    }

    $questions = $body['questions'] ?? null;
    if (!is_array($questions) || !array_is_list($questions) || count($questions) < 1 || count($questions) > 200) {
        respond(422, ['error' => 'حداقل یک سوال برای آزمون لازم است.']);
    }

    $cleanQuestions = [];
    foreach ($questions as $index => $question) {
        $number = faDigits($index + 1);
        if (!is_array($question)) {
            respond(422, ['error' => "اطلاعات سوال {$number} معتبر نیست."]);
        }
        $prompt = is_string($question['prompt'] ?? null) ? trim($question['prompt']) : '';
        if (!lengthBetween($prompt, 1, 2000)) {
            respond(422, ['error' => "متن سوال {$number} را وارد کنید."]);
        }
        $type = $question['type'] ?? 'choice';
        if (!in_array($type, ['choice', 'short'], true)) {
            respond(422, ['error' => "نوع سوال {$number} معتبر نیست."]);
        }
        if ($type === 'short') {
            $cleanQuestions[] = ['prompt' => $prompt, 'type' => 'short', 'options' => [], 'correct' => null];
            continue;
        }
        $options = $question['options'] ?? null;
        if (!is_array($options) || !array_is_list($options) || count($options) < 2 || count($options) > 20) {
            respond(422, ['error' => "گزینه‌های سوال {$number} کامل نیست."]);
        }
        $cleanOptions = [];
        foreach ($options as $option) {
            $option = is_string($option) ? trim($option) : '';
            if (!lengthBetween($option, 1, 500)) {
                respond(422, ['error' => "گزینه‌های سوال {$number} را کامل کنید."]);
            }
            $cleanOptions[] = $option;
        }
        $correct = $question['correct'] ?? null;
        if (!is_int($correct) || $correct < 0 || $correct >= count($cleanOptions)) {
            respond(422, ['error' => "گزینه صحیح سوال {$number} را انتخاب کنید."]);
        }
        $cleanQuestions[] = [
            'prompt' => $prompt,
            'type' => 'choice',
            'options' => $cleanOptions,
            'correct' => $correct,
        ];
    }

    return [
        'title' => $title,
        'description' => $description,
        'duration' => $duration,
        'start_at' => $startAt,
        'questions' => $cleanQuestions,
    ];
}

/**
 * Submitted answers are graded leniently: any answer that does not match the
 * exam structure simply counts as unanswered instead of blocking submission.
 */
function sanitizeAnswers(array $exam, mixed $rawAnswers): array
{
    $questions = $exam['questions'];
    $list = is_array($rawAnswers) && array_is_list($rawAnswers) ? $rawAnswers : [];
    $cleanAnswers = [];
    foreach ($questions as $index => $question) {
        $answer = $list[$index] ?? null;
        if (($question['type'] ?? 'choice') === 'choice') {
            $optionCount = count($question['options']);
            $cleanAnswers[] = (is_int($answer) && $answer >= 0 && $answer < $optionCount) ? $answer : null;
            continue;
        }
        $answer = is_string($answer) ? trim($answer) : '';
        if (preg_match_all('/./us', $answer) > 5000) {
            $answer = mb_substr($answer, 0, 5000);
        }
        $cleanAnswers[] = $answer;
    }
    return $cleanAnswers;
}

function buildDetails(array $questions, array $answers): array
{
    $details = [];
    foreach ($questions as $index => $question) {
        $answer = $answers[$index] ?? null;
        if (($question['type'] ?? 'choice') === 'choice') {
            $correctIndex = (int) $question['correct'];
            $details[] = [
                'type' => 'choice',
                'prompt' => $question['prompt'],
                'options' => $question['options'],
                'answer' => $answer,
                'correctIndex' => $correctIndex,
                'correct' => is_int($answer) && $answer === $correctIndex,
            ];
        } else {
            $details[] = [
                'type' => 'short',
                'prompt' => $question['prompt'],
                'answer' => is_string($answer) ? $answer : '',
                'correct' => null,
            ];
        }
    }
    return $details;
}

function countChoiceQuestions(array $questions): int
{
    $count = 0;
    foreach ($questions as $question) {
        if (($question['type'] ?? 'choice') === 'choice') {
            $count++;
        }
    }
    return $count;
}

function blankAnswers(array $questions): array
{
    $answers = [];
    foreach ($questions as $question) {
        $answers[] = (($question['type'] ?? 'choice') === 'choice') ? null : '';
    }
    return $answers;
}

function getDraft(PDO $pdo, array $body): never
{
    $statement = $pdo->prepare('SELECT value_json FROM app_state WHERE state_key = ?');
    $statement->execute([DRAFT_KEY]);
    $raw = $statement->fetchColumn();
    $draft = null;
    if (is_string($raw) && $raw !== '') {
        try {
            $decoded = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
            if (is_array($decoded)) {
                $draft = $decoded;
            }
        } catch (Throwable) {
            $draft = null;
        }
    }
    respond(200, ['draft' => $draft]);
}

function saveDraft(PDO $pdo, array $body): never
{
    $draft = $body['draft'] ?? null;
    if (!is_array($draft)) {
        respond(422, ['error' => 'پیش‌نویس معتبر نیست.']);
    }
    $encoded = json_encode($draft, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    if (strlen($encoded) > 4_000_000) {
        respond(413, ['error' => 'حجم پیش‌نویس بیش از حد مجاز است.']);
    }
    $statement = $pdo->prepare("INSERT INTO app_state (state_key, value_json, updated_at)
        VALUES (:key, :value, CURRENT_TIMESTAMP)
        ON CONFLICT(state_key) DO UPDATE SET value_json = excluded.value_json, updated_at = CURRENT_TIMESTAMP");
    $statement->execute([':key' => DRAFT_KEY, ':value' => $encoded]);
    respond(200, ['saved' => true]);
}

function deleteDraft(PDO $pdo, array $body): never
{
    $statement = $pdo->prepare('DELETE FROM app_state WHERE state_key = ?');
    $statement->execute([DRAFT_KEY]);
    respond(200, ['deleted' => true]);
}

function publishExam(PDO $pdo, array $body): never
{
    // Guard against accidental double-clicks or link spam: reject an identical exam
    // that was just published a few seconds ago.
    $exam = validateExamPayload($body);
    $duplicateCheck = $pdo->prepare("SELECT id FROM exams
        WHERE title = ? AND duration_minutes = ? AND start_at IS ? AND questions_json = ? AND created_at > ?
        LIMIT 1");
    $duplicateCheck->execute([
        $exam['title'],
        $exam['duration'],
        $exam['start_at'],
        json_encode($exam['questions'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        nowMs() - 10_000,
    ]);
    $existingId = $duplicateCheck->fetchColumn();
    if (is_string($existingId) && $existingId !== '') {
        respond(200, ['id' => $existingId, 'reused' => true]);
    }
    $questionsJson = json_encode($exam['questions'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    $now = nowMs();

    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $id = null;
        $check = $pdo->prepare('SELECT 1 FROM exams WHERE id = ?');
        for ($attempt = 0; $attempt < 25; $attempt++) {
            $candidate = generateExamId();
            $check->execute([$candidate]);
            if (!$check->fetchColumn()) {
                $id = $candidate;
                break;
            }
        }
        if ($id === null) {
            $pdo->exec('ROLLBACK');
            respond(500, ['error' => 'ساخت لینک آزمون ممکن نشد. دوباره تلاش کنید.']);
        }
        $statement = $pdo->prepare('INSERT INTO exams
            (id, title, description, duration_minutes, start_at, questions_json, question_count, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $statement->execute([
            $id,
            $exam['title'],
            $exam['description'],
            $exam['duration'],
            $exam['start_at'],
            $questionsJson,
            count($exam['questions']),
            $now,
            $now,
        ]);
        $pdo->exec('COMMIT');
    } catch (Throwable $error) {
        try {
            $pdo->exec('ROLLBACK');
        } catch (Throwable) {
        }
        throw $error;
    }

    respond(200, ['id' => $id]);
}

function getExam(PDO $pdo, array $body): never
{
    $id = normalizeExamId($_GET['id'] ?? null);
    if ($id === null) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست.', 'code' => 'not_found']);
    }
    $exam = loadExam($pdo, $id);
    if (!$exam) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست یا حذف شده است.', 'code' => 'not_found']);
    }

    $publicQuestions = array_map(static function (array $question): array {
        if (($question['type'] ?? 'choice') === 'choice') {
            return [
                'type' => 'choice',
                'prompt' => $question['prompt'],
                'options' => $question['options'],
            ];
        }
        return ['type' => 'short', 'prompt' => $question['prompt']];
    }, $exam['questions']);

    $statement = $pdo->prepare('SELECT name, started_at, submitted_at FROM attempts WHERE exam_id = ? AND ip_hash = ?');
    $statement->execute([$id, clientIpHash()]);
    $attempt = $statement->fetch();

    $status = 'new';
    $attemptPayload = null;
    if ($attempt) {
        if ($attempt['submitted_at'] !== null) {
            $status = 'submitted';
        } else {
            $status = 'active';
            $attemptPayload = [
                'name' => $attempt['name'],
                'startedAt' => (int) $attempt['started_at'],
            ];
        }
    }

    respond(200, [
        'exam' => [
            'id' => $id,
            'title' => $exam['title'],
            'description' => $exam['description'],
            'duration' => $exam['duration'],
            'startAt' => $exam['start_at'],
            'questions' => $publicQuestions,
        ],
        'status' => $status,
        'attempt' => $attemptPayload,
        'now' => nowMs(),
    ]);
}

function startAttempt(PDO $pdo, array $body): never
{
    $id = normalizeExamId($body['examId'] ?? null);
    if ($id === null) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست.', 'code' => 'not_found']);
    }
    $exam = loadExam($pdo, $id);
    if (!$exam) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست یا حذف شده است.', 'code' => 'not_found']);
    }
    $name = requireStudentName($body['name'] ?? null);
    $ipHash = clientIpHash();
    $now = nowMs();

    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $statement = $pdo->prepare('SELECT name, started_at, submitted_at FROM attempts WHERE exam_id = ? AND ip_hash = ?');
        $statement->execute([$id, $ipHash]);
        $attempt = $statement->fetch();

        if ($attempt && $attempt['submitted_at'] !== null) {
            $pdo->exec('ROLLBACK');
            respond(409, ['error' => 'شما قبلاً در این آزمون شرکت کرده‌اید.', 'code' => 'already_submitted']);
        }

        if (!$attempt) {
            if ($exam['start_at'] !== null && $now < $exam['start_at']) {
                $pdo->exec('ROLLBACK');
                respond(409, [
                    'error' => 'آزمون هنوز شروع نشده است.',
                    'code' => 'not_started',
                    'startAt' => $exam['start_at'],
                    'now' => $now,
                ]);
            }
            $insert = $pdo->prepare('INSERT INTO attempts (exam_id, ip_hash, name, started_at) VALUES (?, ?, ?, ?)');
            $insert->execute([$id, $ipHash, $name, $now]);
            $pdo->exec('COMMIT');
            respond(200, ['name' => $name, 'startedAt' => $now, 'now' => $now]);
        }

        $startedAt = (int) $attempt['started_at'];
        $storedName = (string) $attempt['name'];
        $pdo->exec('COMMIT');
    } catch (Throwable $error) {
        try {
            $pdo->exec('ROLLBACK');
        } catch (Throwable) {
        }
        throw $error;
    }

    respond(200, ['name' => $storedName, 'startedAt' => $startedAt, 'now' => nowMs()]);
}

function submitAttempt(PDO $pdo, array $body): never
{
    $id = normalizeExamId($body['examId'] ?? null);
    if ($id === null) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست.', 'code' => 'not_found']);
    }
    $exam = loadExam($pdo, $id);
    if (!$exam) {
        respond(404, ['error' => 'لینک آزمون معتبر نیست یا حذف شده است.', 'code' => 'not_found']);
    }
    $answers = sanitizeAnswers($exam, $body['answers'] ?? null);
    $timedOutInput = $body['timedOut'] ?? false;
    if (!is_bool($timedOutInput)) {
        respond(422, ['error' => 'اطلاعات ارسال معتبر نیست.']);
    }

    $questions = $exam['questions'];
    $choiceCount = countChoiceQuestions($questions);
    $correctCount = 0;
    foreach ($questions as $index => $question) {
        if (($question['type'] ?? 'choice') === 'choice'
            && is_int($answers[$index])
            && $answers[$index] === (int) $question['correct']) {
            $correctCount++;
        }
    }

    $ipHash = clientIpHash();
    $durationMs = $exam['duration'] * 60_000;

    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $statement = $pdo->prepare('SELECT name, started_at, submitted_at FROM attempts WHERE exam_id = ? AND ip_hash = ?');
        $statement->execute([$id, $ipHash]);
        $attempt = $statement->fetch();

        if (!$attempt) {
            $pdo->exec('ROLLBACK');
            respond(409, ['error' => 'ابتدا آزمون را شروع کنید.', 'code' => 'not_started']);
        }
        if ($attempt['submitted_at'] !== null) {
            $pdo->exec('ROLLBACK');
            respond(409, ['error' => 'شما قبلاً در این آزمون شرکت کرده‌اید.', 'code' => 'already_submitted']);
        }

        $now = nowMs();
        $startedAt = (int) $attempt['started_at'];
        $elapsed = max(0, $now - $startedAt);
        $timedOut = $timedOutInput || $elapsed > $durationMs;
        // Answers sent after the exam time (plus a short grace period) are not accepted.
        if ($elapsed > $durationMs + 30_000) {
            $answers = blankAnswers($questions);
            $correctCount = 0;
            $timedOut = true;
        }
        $elapsedSeconds = max(1, (int) floor(min($elapsed, $durationMs) / 1000));
        $answersJson = json_encode($answers, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

        $update = $pdo->prepare('UPDATE attempts
            SET submitted_at = ?, answers_json = ?, correct_count = ?, timed_out = ?, elapsed_seconds = ?
            WHERE exam_id = ? AND ip_hash = ? AND submitted_at IS NULL');
        $update->execute([
            $now,
            $answersJson,
            $correctCount,
            $timedOut ? 1 : 0,
            $elapsedSeconds,
            $id,
            $ipHash,
        ]);
        $pdo->exec('COMMIT');
    } catch (Throwable $error) {
        try {
            $pdo->exec('ROLLBACK');
        } catch (Throwable) {
        }
        throw $error;
    }

    respond(200, [
        'saved' => true,
        'result' => [
            'name' => (string) $attempt['name'],
            'correctCount' => $correctCount,
            'choiceCount' => $choiceCount,
            'questionCount' => count($questions),
            'timedOut' => $timedOut,
            'elapsedSeconds' => $elapsedSeconds,
            'submittedAt' => $now,
            'details' => buildDetails($questions, $answers),
        ],
    ]);
}

function listExams(PDO $pdo, array $body): never
{
    $rows = $pdo->query('SELECT e.id, e.title, e.duration_minutes, e.question_count, e.start_at, e.created_at, e.updated_at,
        (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id AND a.submitted_at IS NOT NULL) AS submission_count
        FROM exams e
        ORDER BY e.updated_at DESC, e.created_at DESC')->fetchAll();
    $exams = array_map(static fn(array $row): array => [
        'id' => $row['id'],
        'title' => $row['title'],
        'duration' => (int) $row['duration_minutes'],
        'questionCount' => (int) $row['question_count'],
        'startAt' => $row['start_at'] !== null ? (int) $row['start_at'] : null,
        'submissionCount' => (int) $row['submission_count'],
        'createdAt' => (int) $row['created_at'],
        'updatedAt' => (int) $row['updated_at'],
    ], $rows);
    respond(200, ['exams' => $exams]);
}

function getResults(PDO $pdo, array $body): never
{
    $id = normalizeExamId($_GET['id'] ?? null);
    if ($id === null) {
        respond(404, ['error' => 'آزمون پیدا نشد.', 'code' => 'not_found']);
    }
    $exam = loadExam($pdo, $id);
    if (!$exam) {
        respond(404, ['error' => 'آزمون پیدا نشد.', 'code' => 'not_found']);
    }
    $questions = $exam['questions'];
    $choiceCount = countChoiceQuestions($questions);

    $statement = $pdo->prepare('SELECT name, answers_json, correct_count, timed_out, elapsed_seconds, submitted_at
        FROM attempts
        WHERE exam_id = ? AND submitted_at IS NOT NULL
        ORDER BY submitted_at ASC');
    $statement->execute([$id]);

    $submissions = [];
    foreach ($statement as $row) {
        $answers = [];
        if (is_string($row['answers_json'])) {
            try {
                $decoded = json_decode($row['answers_json'], true, 512, JSON_THROW_ON_ERROR);
                if (is_array($decoded)) {
                    $answers = $decoded;
                }
            } catch (Throwable) {
                $answers = [];
            }
        }
        $submissions[] = [
            'name' => $row['name'],
            'correctCount' => (int) $row['correct_count'],
            'choiceCount' => $choiceCount,
            'questionCount' => count($questions),
            'timedOut' => (bool) $row['timed_out'],
            'elapsedSeconds' => (int) $row['elapsed_seconds'],
            'submittedAt' => (int) $row['submitted_at'],
            'details' => buildDetails($questions, $answers),
        ];
    }

    respond(200, [
        'exam' => [
            'id' => $id,
            'title' => $exam['title'],
            'description' => $exam['description'],
            'duration' => $exam['duration'],
            'startAt' => $exam['start_at'],
            'questionCount' => count($questions),
            'choiceCount' => $choiceCount,
        ],
        'submissions' => $submissions,
    ]);
}

try {
    $pdo = database();
    $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    $action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

    $routes = [
        'GET' => [
            'draft' => 'getDraft',
            'exam' => 'getExam',
            'exams' => 'listExams',
            'results' => 'getResults',
        ],
        'POST' => [
            'draft' => 'saveDraft',
            'publish' => 'publishExam',
            'start' => 'startAttempt',
            'submit' => 'submitAttempt',
        ],
        'DELETE' => [
            'draft' => 'deleteDraft',
        ],
    ];

    if (!isset($routes[$method])) {
        header('Allow: GET, POST, DELETE');
        respond(405, ['error' => 'متد درخواست پشتیبانی نمی‌شود.']);
    }
    if (!isset($routes[$method][$action])) {
        respond(404, ['error' => 'درخواست نامعتبر است.']);
    }
    $handler = $routes[$method][$action];
    $body = ($method === 'POST') ? requestBody() : [];
    $handler($pdo, $body);
} catch (Throwable $error) {
    error_log($error->getMessage());
    respond(500, ['error' => 'خطای داخلی سرور.']);
}
