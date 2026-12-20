import { personFirstName } from './push.service';

type NotifyUser = Parameters<typeof personFirstName>[0];

function money(value: number, ar: boolean) {
  return new Intl.NumberFormat(ar ? 'ar-EG' : 'en-EG', {
    maximumFractionDigits: 2,
  }).format(value);
}

export function subscriptionReminderNotice(
  user: NotifyUser,
  name: string,
  renewsOn: string,
) {
  const ar = user.locale === 'ar';
  const first = personFirstName(user);
  return {
    kind: 'SUBSCRIPTION_REMINDER' as const,
    title: ar ? 'تذكير بالاشتراك' : 'Subscription reminder',
    body: ar
      ? `${first}، ${name} يتجدد في ${renewsOn}`
      : `${first}, ${name} renews on ${renewsOn}`,
    url: '/profile/helpers/subscriptions',
  };
}

export function expiryReminderNotice(
  user: NotifyUser,
  label: string,
  expiresOn: string,
) {
  const ar = user.locale === 'ar';
  const first = personFirstName(user);
  return {
    kind: 'EXPIRY_REMINDER' as const,
    title: ar ? 'تذكير بانتهاء الصلاحية' : 'Expiry reminder',
    body: ar
      ? `${first}، ${label} ينتهي في ${expiresOn}`
      : `${first}, ${label} expires on ${expiresOn}`,
    url: '/profile/helpers/expiry',
  };
}

export function currencyWatchNotice(
  user: NotifyUser,
  currency: string,
  quote: number,
  target: number,
  direction: 'AT_OR_ABOVE' | 'AT_OR_BELOW',
) {
  const ar = user.locale === 'ar';
  const first = personFirstName(user);
  const side =
    direction === 'AT_OR_ABOVE'
      ? ar
        ? 'عند أو أعلى من'
        : 'at or above'
      : ar
        ? 'عند أو أقل من'
        : 'at or below';
  return {
    kind: 'CURRENCY_WATCH' as const,
    title: ar ? 'تنبيه سعر العملة' : 'Currency watch',
    body: ar
      ? `${first}، ${currency} الآن ${money(quote, true)} ج.م ${side} ${money(target, true)}`
      : `${first}, ${currency} is ${money(quote, false)} EGP, ${side} ${money(target, false)}`,
    url: '/profile/helpers/currency',
  };
}

export function goldWatchNotice(
  user: NotifyUser,
  karat: number,
  quote: number,
  target: number,
  direction: 'AT_OR_ABOVE' | 'AT_OR_BELOW',
) {
  const ar = user.locale === 'ar';
  const first = personFirstName(user);
  const side =
    direction === 'AT_OR_ABOVE'
      ? ar
        ? 'عند أو أعلى من'
        : 'at or above'
      : ar
        ? 'عند أو أقل من'
        : 'at or below';
  return {
    kind: 'GOLD_WATCH' as const,
    title: ar ? 'تنبيه سعر الذهب' : 'Gold watch',
    body: ar
      ? `${first}، ذهب ${karat} الآن ${money(quote, true)} ج.م/جرام ${side} ${money(target, true)}`
      : `${first}, ${karat}K gold is ${money(quote, false)} EGP/g, ${side} ${money(target, false)}`,
    url: '/profile/helpers/gold',
  };
}
