/** Принимает только одну веб-ссылку, оставляя прочий текст штатному обработчику вставки. */
export function pastedUrl(value?: string): string | null {
  const text = value?.trim();
  return text && /^https?:\/\/\S+$/i.test(text) && URL.canParse(text) ? text : null;
}
