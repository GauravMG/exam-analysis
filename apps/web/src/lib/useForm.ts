import { useState } from 'react';
import { ApiError } from './api';

/** Minimal form state helper that maps server 422 details to field errors. */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof T>(k: K, v: T[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => {
      if (!e[k as string]) return e;
      const n = { ...e };
      delete n[k as string];
      return n;
    });
  };
  const handleError = (e: unknown) => {
    if (e instanceof ApiError) {
      const fe = e.fieldErrors;
      setErrors(fe);
      setFormError(Object.keys(fe).length ? (e.status === 422 ? null : e.message) : e.message);
    } else setFormError('Something went wrong. Please try again.');
  };
  const reset = (v: T = initial) => {
    setValues(v);
    setErrors({});
    setFormError(null);
  };
  return { values, set, setValues, errors, setErrors, formError, setFormError, handleError, reset };
}
