import { useId } from 'react';

import { Field, describedBy, inputClass } from '@/components/admin/meetups/MeetupShared';
import { endsNextDay, type MeetupFormErrors, type Schedule } from '@/lib/meetup-form';

interface ScheduleFieldsProps {
  value: Schedule;
  onChange: (change: Partial<Schedule>) => void;
  errors: MeetupFormErrors;
  disabled: boolean;
  /** 복제는 날짜만 고른다. */
  dateOnly?: boolean;
}

/** 날짜와 시각. 모두 서울 기준이고 기기 시간대를 쓰지 않는다. */
export function ScheduleFields({
  value,
  onChange,
  errors,
  disabled,
  dateOnly,
}: ScheduleFieldsProps) {
  const id = useId();
  const field = (name: 'date' | 'startTime' | 'endTime', helper?: string) => ({
    id: `${id}-${name}`,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': describedBy(`${id}-${name}`, helper !== undefined, !!errors[name]),
    disabled,
    required: true,
  });
  return (
    <>
      <Field id={`${id}-date`} label="날짜" error={errors.date}>
        <input
          type="date"
          value={value.date}
          onChange={(event) => onChange({ date: event.target.value })}
          className={inputClass}
          {...field('date')}
        />
      </Field>
      {dateOnly ? (
        <p className="text-sm text-muted">
          서울 시각 <span className="tabular-nums">{value.startTime}</span> –{' '}
          <span className="tabular-nums">{value.endTime}</span>
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field
            id={`${id}-startTime`}
            label="시작 시각"
            helper="서울 시각"
            error={errors.startTime}
          >
            <input
              type="time"
              value={value.startTime}
              onChange={(event) => onChange({ startTime: event.target.value })}
              className={inputClass}
              {...field('startTime', '서울 시각')}
            />
          </Field>
          <Field id={`${id}-endTime`} label="종료 시각" error={errors.endTime}>
            <input
              type="time"
              value={value.endTime}
              onChange={(event) => onChange({ endTime: event.target.value })}
              className={inputClass}
              {...field('endTime')}
            />
          </Field>
        </div>
      )}
      {endsNextDay(value) && (
        <p role="status" className="text-sm font-semibold">
          다음 날 {value.endTime}에 끝나요.
        </p>
      )}
    </>
  );
}
