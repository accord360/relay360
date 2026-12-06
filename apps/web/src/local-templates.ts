import type { EmailTemplate } from "./templates";
export const LIBRARY_KEY = "relay360.local-templates.v1";
export const DRAFT_KEY = "relay360.local-draft.v1";
export function isTemplate(value: unknown): value is EmailTemplate {
  const t = value as EmailTemplate;
  return (
    !!t &&
    typeof t === "object" &&
    typeof t.name === "string" &&
    t.name.length <= 128 &&
    typeof t.subject === "string" &&
    t.subject.length <= 998 &&
    (t.format === "text" || t.format === "html") &&
    typeof t.body === "string" &&
    t.body.length <= 262144
  );
}
export function readLibrary(): EmailTemplate[] {
  const stored = localStorage.getItem(LIBRARY_KEY);
  if (stored === null) return [];
  const data = JSON.parse(stored);
  if (
    data.version !== 1 ||
    !Array.isArray(data.templates) ||
    data.templates.length > 100 ||
    !data.templates.every(isTemplate)
  )
    throw Error(
      "The local template library could not be read. Existing browser data has been preserved.",
    );
  return data.templates;
}
export function saveLocal(template: EmailTemplate): EmailTemplate[] {
  if (
    !isTemplate(template) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(template.name) ||
    !template.subject.trim() ||
    !template.body.trim()
  )
    throw Error("Enter a template name, subject and body before saving.");
  const items = readLibrary().filter((t) => t.name !== template.name);
  items.push({ ...template });
  return writeLibrary(items);
}
function writeLibrary(items: EmailTemplate[]): EmailTemplate[] {
  if (items.length > 100)
    throw Error(
      "This browser library holds up to 100 templates. Delete an unused template first.",
    );
  items.sort((a, b) => a.name.localeCompare(b.name));
  const data = JSON.stringify({ version: 1, templates: items });
  if (data.length > 2 * 1024 * 1024)
    throw Error(
      "This browser template library is full. Delete an unused template first.",
    );
  localStorage.setItem(LIBRARY_KEY, data);
  return items;
}
export function deleteLocal(name: string) {
  return writeLibrary(readLibrary().filter((t) => t.name !== name));
}
export function readDraft(): { draft: EmailTemplate; values: string } | null {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  const data = JSON.parse(raw);
  if (
    data.version !== 1 ||
    !isTemplate(data.draft) ||
    typeof data.values !== "string"
  )
    return null;
  return { draft: data.draft, values: data.values };
}
export function saveDraft(draft: EmailTemplate, values: string) {
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({ version: 1, draft, values }),
  );
}
