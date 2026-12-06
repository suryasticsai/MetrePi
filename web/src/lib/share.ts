/** Web Share API with clipboard fallback. */

export async function shareOrCopy(opts: { title: string; text: string; url: string }): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share) {
      await navigator.share(opts);
      return 'shared';
    }
  } catch {
    /* user cancelled share sheet — fall through to copy */
  }
  try {
    await navigator.clipboard.writeText(opts.url || opts.text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** SMS deep link to a contact (SOS / trip share). */
export function smsLink(phone: string, body: string): string {
  return `sms:${phone}?body=${encodeURIComponent(body)}`;
}
