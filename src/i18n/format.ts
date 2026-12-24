/**
 * Locale-aware formatting (Intl). Amounts always show their sign and currency:
 * "−12,50 €", "+1 234,56 €".
 */
import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import { currencyExponent, minorToNumber } from '@/domain/money/money';
import { parseCivilDate, parsePeriod } from '@/domain/common/civil-date';
import { useFormatOptions } from './index';

export interface Formatters {
  readonly locale: string;
  readonly currency: string;
  /** "€", "CHF": as written next to an amount. */
  readonly symbol: string;
  /** Decimal separator of the locale. */
  readonly decimal: string;
  /** Signed amount: +12,50 € / −12,50 € (0,00 € without sign). */
  money: (
    minor: number,
    options?: { sign?: 'always' | 'auto' | 'never'; currency?: string; compact?: boolean },
  ) => string;
  /** As shown in lists: an expense is plain, anything coming in has a "+". */
  amount: (minor: number, kind: 'expense' | 'income' | 'transfer') => string;
  /** Without cents when there are none: 440 €, 36,50 €. A negative value keeps its sign. */
  round: (minor: number) => string;
  /** Whole units only, never rounded up: the main figure of the month. */
  whole: (minor: number) => string;
  /** Plain number in the user's locale, for editable fields (12,5). */
  amountInput: (minor: number) => string;
  date: (civil: string) => string;
  dateLong: (civil: string) => string;
  weekdayDate: (civil: string) => string;
  /** "Mardi 19", inside a month already named. */
  weekdayDay: (civil: string) => string;
  period: (period: string, style?: 'long' | 'short') => string;
  /** "janv.", without year. */
  monthName: (month: number) => string;
  /** "5", "1er": day of the month as written in the locale. */
  day: (civil: string) => string;
  percent: (ratio: number, digits?: number) => string;
  number: (n: number) => string;
  dateTime: (iso: string) => string;
  bytes: (n: number) => string;
}

const MINUS = '−';

export function createFormatters(locale: string, currency: string, dateFormat: string): Formatters {
  const exp = currencyExponent(currency);
  const cache = new Map<string, Intl.NumberFormat>();
  const nf = (key: string, opts: Intl.NumberFormatOptions): Intl.NumberFormat => {
    let f = cache.get(key);
    if (!f) {
      f = new Intl.NumberFormat(locale, opts);
      cache.set(key, f);
    }
    return f;
  };
  const toDate = (civil: string): Date | null => {
    const ymd = parseCivilDate(civil);
    return ymd ? new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d, 12)) : null;
  };
  const dateShort = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const dateLong = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  const weekdayDay = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const monthLong = new Intl.DateTimeFormat(locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const monthShort = new Intl.DateTimeFormat(locale, {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
  const monthOnly = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const money: Formatters['money'] = (minor, options = {}) => {
    const cur = options.currency ?? currency;
    const signDisplay =
      options.sign === 'never' ? 'never' : options.sign === 'auto' ? 'auto' : 'exceptZero';
    const key = `m|${cur}|${signDisplay}|${options.compact ? 'c' : ''}`;
    const f = nf(key, {
      style: 'currency',
      currency: cur,
      signDisplay,
      ...(options.compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}),
    });
    return f.format(minorToNumber(minor, cur)).replace('-', MINUS);
  };
  const unit = 10 ** exp;
  const parts = nf('s', { style: 'currency', currency, minimumFractionDigits: 1 }).formatToParts(
    1.5,
  );
  return {
    locale,
    currency,
    symbol: parts.find((p) => p.type === 'currency')?.value ?? currency,
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? ',',
    money,
    amount: (minor, kind) =>
      money(minor, { sign: kind === 'expense' && minor <= 0 ? 'never' : 'always' }),
    round: (minor) =>
      nf(`r|${minor % unit === 0 ? 0 : exp}`, {
        style: 'currency',
        currency,
        minimumFractionDigits: minor % unit === 0 ? 0 : exp,
        maximumFractionDigits: minor % unit === 0 ? 0 : exp,
      })
        .format(minorToNumber(minor, currency))
        .replace('-', MINUS),
    whole: (minor) =>
      nf('w', { style: 'currency', currency, maximumFractionDigits: 0 })
        .format(Math.floor(minor / unit))
        .replace('-', MINUS),
    amountInput: (minor) =>
      nf(`i|${exp}`, {
        minimumFractionDigits: 0,
        maximumFractionDigits: exp,
        useGrouping: false,
      }).format(minorToNumber(Math.abs(minor), currency)),
    date: (civil) => {
      if (dateFormat === 'yyyy-MM-dd') return civil;
      const d = toDate(civil);
      if (!d) return civil;
      if (dateFormat === 'dd/MM/yyyy') {
        const [y, m, day] = civil.split('-');
        return `${day}/${m}/${y}`;
      }
      return dateShort.format(d);
    },
    dateLong: (civil) => {
      const d = toDate(civil);
      return d ? dateLong.format(d) : civil;
    },
    weekdayDate: (civil) => {
      const d = toDate(civil);
      if (!d) return civil;
      const text = weekday.format(d);
      return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    },
    weekdayDay: (civil) => {
      const d = toDate(civil);
      if (!d) return civil;
      const text = weekdayDay.format(d);
      return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    },
    period: (period, style = 'long') => {
      const { y, m } = parsePeriod(period);
      const d = new Date(Date.UTC(y, m - 1, 15));
      const text = (style === 'long' ? monthLong : monthShort).format(d);
      return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
    },
    monthName: (month) => monthOnly.format(new Date(Date.UTC(2026, month - 1, 15))),
    day: (civil) => {
      const d = Number(civil.slice(8));
      return d === 1 && locale.startsWith('fr') ? '1er' : String(d);
    },
    percent: (ratio, digits = 0) =>
      nf(`p|${digits}`, {
        style: 'percent',
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
      }).format(ratio),
    number: (n) => nf('n', {}).format(n),
    dateTime: (iso) => dateTime.format(new Date(iso)),
    bytes: (n) => {
      const units = ['B', 'kB', 'MB', 'GB'];
      let v = n;
      let i = 0;
      while (v >= 1000 && i < units.length - 1) {
        v /= 1000;
        i += 1;
      }
      return `${nf('b', { maximumFractionDigits: 1 }).format(v)} ${units[i]}`;
    },
  };
}

export function useFormat(): Formatters {
  const intl = useIntl();
  const { currency, dateFormat } = useFormatOptions();
  return useMemo(
    () => createFormatters(intl.locale, currency, dateFormat),
    [intl.locale, currency, dateFormat],
  );
}
