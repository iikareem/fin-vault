export function quoteMeets(
  quote: number,
  target: number,
  direction: 'AT_OR_ABOVE' | 'AT_OR_BELOW',
) {
  if (
    !Number.isFinite(quote) ||
    quote <= 0 ||
    !Number.isFinite(target) ||
    target <= 0
  ) {
    return false;
  }
  return direction === 'AT_OR_ABOVE' ? quote >= target : quote <= target;
}
