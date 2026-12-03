<?php
// Automatic daily start: which days, at what time (Tehran), until when.
// Tehran has had no daylight saving time since 2022, so a fixed +03:30.

final class Auto
{
    const TZ = '+03:30';
    const DAY = 86400000;

    public static function tz()
    {
        return new DateTimeZone(self::TZ);
    }

    /** Tehran calendar date (Y-m-d) of a server time in ms. */
    public static function date($ms)
    {
        $d = new DateTime('@' . intdiv((int) $ms, 1000));
        $d->setTimezone(self::tz());
        return $d->format('Y-m-d');
    }

    /** 0 = Saturday ... 6 = Friday (the Persian week). */
    public static function weekday($date)
    {
        $d = new DateTime($date . ' 12:00', self::tz());
        return ((int) $d->format('w') + 1) % 7;
    }

    public static function startMs($date, $time)
    {
        $d = new DateTime($date . ' ' . $time, self::tz());
        return $d->getTimestamp() * 1000;
    }

    public static function decode($json)
    {
        if (!$json) {
            return null;
        }
        $a = json_decode($json, true);
        return is_array($a) && isset($a['time'], $a['days']) ? $a : null;
    }

    public static function runsOn(array $auto, $date)
    {
        if ($auto['until'] !== null && $date > $auto['until']) {
            return false;
        }
        return in_array(self::weekday($date), $auto['days'], true);
    }

    public static function validate(array $body, $today)
    {
        $time = isset($body['time']) ? (string) $body['time'] : '';
        if (!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            throw new HttpError(400, 'ساعت شروع نامعتبر است.');
        }
        $days = isset($body['days']) && is_array($body['days']) ? $body['days'] : [];
        $clean = [];
        foreach ($days as $d) {
            if (!is_int($d) || $d < 0 || $d > 6) {
                throw new HttpError(400, 'روزهای اجرا نامعتبر است.');
            }
            $clean[$d] = $d;
        }
        if (!$clean) {
            throw new HttpError(400, 'حداقل یک روز را انتخاب کن.');
        }
        sort($clean);
        $until = isset($body['until']) ? $body['until'] : null;
        if ($until !== null) {
            $dt = is_string($until) ? DateTime::createFromFormat('!Y-m-d', $until, self::tz()) : false;
            if (!$dt || $dt->format('Y-m-d') !== $until) {
                throw new HttpError(400, 'تاریخ پایان نامعتبر است.');
            }
            if ($until < $today) {
                throw new HttpError(400, 'تاریخ پایان گذشته است.');
            }
        }
        return ['time' => $time, 'days' => array_values($clean), 'until' => $until];
    }

    /** Start time (ms) of the next automatic run, or null if none is left. */
    public static function nextRun(array $auto, array $g, $now)
    {
        $today = self::date($now);
        $base = self::startMs($today, '12:00');
        for ($i = 0; $i < 400; $i++) {
            $date = self::date($base + $i * self::DAY);
            if ($auto['until'] !== null && $date > $auto['until']) {
                return null;
            }
            if ($date === $g['skip_date'] || !self::runsOn($auto, $date)) {
                continue;
            }
            $start = self::startMs($date, $auto['time']);
            if ($date === $today && ($g['last_auto_date'] === $today || $now >= $start)) {
                continue;
            }
            return $start;
        }
        return null;
    }
}
