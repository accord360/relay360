// Keep the delivered HTML intact. Only the renderer's outer branding wrapper
// needs an external stylesheet in the sandboxed browser preview.
export function emailPreviewDocument(html: string) {
  const wrapper =
    /^<div style="border-top:4px solid #([0-9a-fA-F]{6});padding:24px">/;
  const color = wrapper.exec(html)?.[1];
  const origin = window.location.origin;
  const stylesheet = color
    ? `<link rel="stylesheet" href="${origin}/assets/email-brand/${color}.css">`
    : "";
  const content = html.replace(wrapper, '<div class="relay-email-brand">');
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src ${origin}/assets/email-brand/; form-action 'none'; base-uri 'none'">${stylesheet}<body>${content}`;
}
