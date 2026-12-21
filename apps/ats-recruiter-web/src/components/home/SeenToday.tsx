'use client';

import { useEffect } from 'react';
import { ENTRANCE_COOKIE } from '../../lib/home/entrance';

/** Remembers the entrance until midnight. */
export function SeenToday() {
  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    document.cookie = `${ENTRANCE_COOKIE}=1; path=/recruiter/today; expires=${midnight.toUTCString()}; samesite=lax`;
  }, []);
  return null;
}
