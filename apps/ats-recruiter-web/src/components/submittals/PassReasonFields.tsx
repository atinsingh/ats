'use client';

import { useId } from 'react';

import { PASS_REASONS, type PassReason } from '../../lib/submittals/submittals';

export function PassReasonFields({
  value,
  onChange,
}: {
  value: PassReason | '';
  onChange: (reason: PassReason) => void;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-col">
      <legend className="text-sm font-medium">Why did they pass?</legend>
      <div className="grid grid-cols-2 gap-x-4">
        {PASS_REASONS.map(([reason, label]) => (
          <label key={reason} className="flex min-h-target items-center gap-2 text-sm">
            <input
              type="radio"
              name={name}
              checked={value === reason}
              onChange={() => onChange(reason)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
