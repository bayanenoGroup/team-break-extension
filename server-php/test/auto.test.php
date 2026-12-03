<?php
// php server-php/test/auto.test.php : automatic daily start, against SQLite.
require __DIR__ . '/../src/Models.php';
require __DIR__ . '/../src/Auto.php';
require __DIR__ . '/../src/Hub.php';

$fail = 0;
function check($name, $ok) { global $fail; echo ($ok ? 'ok   ' : 'FAIL ') . $name . "\n"; if (!$ok) $fail++; }
function at($s) { return (new DateTime($s, new DateTimeZone('+03:30')))->getTimestamp() * 1000; }

$db = new PDO('sqlite::memory:');
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$hub = new Hub($db);
$call = function ($m, $p, $b, $tok, $now) use ($hub) {
    Hub::$fixedNow = $now;
    return $hub->handle($m, $p, $b, $tok ? 'Bearer ' . $tok : '', '1.1.1.1');
};

// 2026-12-05 is a Saturday.
$t = at('2026-12-05 08:00');
list(, $o) = $call('POST', '/api/register', ['name' => 'owner'], null, $t);
$own = $o['token'];
list(, $m) = $call('POST', '/api/register', ['name' => 'member'], null, $t);
$mem = $m['token'];
$call('POST', '/api/groups/create', ['name' => 'g'], $own, $t);
list($st) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0]], $own, $t);
check('auto needs a model first', $st === 409);
list(, $s) = $call('POST', '/api/groups/select-model', ['modelId' => 'pomodoro', 'cycles' => 2], $own, $t);
$code = $s['group']['code'];
$call('POST', '/api/groups/join', ['code' => $code], $mem, $t);

list($st) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '9:00', 'days' => [0]], $own, $t);
check('bad time rejected', $st === 400);
list($st) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => []], $own, $t);
check('no days rejected', $st === 400);
list($st) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0], 'until' => '2026-12-01'], $own, $t);
check('past end date rejected', $st === 400);
list($st) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0]], $mem, $t);
check('member cannot set auto', $st === 403);

// Saturday..Wednesday, until 2026-12-12 (next Saturday).
list($st, $s) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0, 1, 2, 3, 4], 'until' => '2026-12-12'], $own, $t);
check('auto saved', $st === 200 && $s['group']['auto']['days'] === [0, 1, 2, 3, 4]);
check('next run is today 09:00', $s['group']['auto']['nextRunAt'] === at('2026-12-05 09:00'));

list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-05 08:59'));
check('not started before 09:00', $s['group']['schedule']['status'] === 'ready');
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-05 09:37'));
check('member request starts the run', $s['group']['schedule']['status'] === 'running');
check('run dated at 09:00 exactly', $s['group']['schedule']['startedAt'] === at('2026-12-05 09:00'));
check('next run is Sunday', $s['group']['auto']['nextRunAt'] === at('2026-12-06 09:00'));

// Owner stops mid-day: no restart the same day.
$call('POST', '/api/groups/stop', [], $own, at('2026-12-05 10:00'));
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-05 10:05'));
check('stop holds for the rest of the day', $s['group']['schedule']['status'] === 'ready');

// Skip next (Sunday).
list(, $s) = $call('POST', '/api/groups/skip-next', [], $own, at('2026-12-05 20:00'));
check('skip marks Sunday', $s['group']['auto']['skipDate'] === '2026-12-06' && $s['group']['auto']['nextRunAt'] === at('2026-12-07 09:00'));
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-06 09:10'));
check('skipped day does not start', $s['group']['schedule']['status'] === 'ready');
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-07 09:01'));
check('Monday starts', $s['group']['schedule']['status'] === 'running' && $s['group']['schedule']['startedAt'] === at('2026-12-07 09:00'));

// Thursday (5) is off.
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-10 09:30'));
check('Thursday off', $s['group']['schedule']['status'] !== 'running' || $s['group']['schedule']['startedAt'] !== at('2026-12-10 09:00'));

// Last day 2026-12-12 runs; after that nothing.
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-12 09:05'));
check('end date itself runs', $s['group']['schedule']['startedAt'] === at('2026-12-12 09:00'));
check('no run after end date', $s['group']['auto']['nextRunAt'] === null);

// Whole run already over when the first request comes: no start.
$call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0, 1, 2, 3, 4, 5, 6]], $own, at('2026-12-13 08:00'));
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-13 20:00'));
check('missed day is not started late', $s['group']['schedule']['startedAt'] === at('2026-12-12 09:00'));

// Saving after today's start time does not start today.
$call('POST', '/api/groups/auto', ['enabled' => false], $own, at('2026-12-14 08:00'));
list(, $s) = $call('POST', '/api/groups/auto', ['enabled' => true, 'time' => '09:00', 'days' => [0, 1, 2, 3, 4, 5, 6]], $own, at('2026-12-14 09:30'));
check('saving late does not start today', $s['group']['schedule']['startedAt'] === at('2026-12-12 09:00') && $s['group']['auto']['nextRunAt'] === at('2026-12-15 09:00'));

// Manual start counts as today's run.
$call('POST', '/api/groups/start', [], $own, at('2026-12-15 08:00'));
$call('POST', '/api/groups/stop', [], $own, at('2026-12-15 08:30'));
list(, $s) = $call('GET', '/api/state', [], $mem, at('2026-12-15 09:10'));
check('manual start replaces the auto run', $s['group']['schedule']['status'] === 'ready');

list(, $s) = $call('POST', '/api/groups/auto', ['enabled' => false], $own, at('2026-12-15 10:00'));
check('auto disabled', $s['group']['auto'] === null);

echo $fail ? "\n$fail failed\n" : "\nall passed\n";
exit($fail ? 1 : 0);
