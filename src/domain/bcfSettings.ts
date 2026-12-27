/**
 * Сохранённые пользователем замечания и автор для экспорта BCF, а также
 * стабильные ключи тем, формируемых из журнала проверок проекта.
 */

export interface ProjectBcfComment {
  id: string;
  /** Ключ замечания журнала проверок; отсутствует у самостоятельного замечания. */
  journalKey?: string;
  /** Заголовок самостоятельного замечания (для темы BCF). */
  title?: string;
  text: string;
  author?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ProjectBcfSettings {
  /** Автор тем и комментариев BCF. */
  author?: string;
  comments?: ProjectBcfComment[];
}

export const BCF_DEFAULT_AUTHOR = "Пользователь ОВ-Проект";

export function journalTopicKey(item: { group: string; screen: string; title: string }): string {
  return `${item.group}|${item.screen}|${item.title}`;
}

function normalizeComment(raw: unknown, index: number, fallbackAuthor: string): ProjectBcfComment | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<ProjectBcfComment>;
  const text = typeof r.text === "string" ? r.text.trim() : "";
  if (text === "") return null;
  const createdAt = typeof r.createdAt === "string" && r.createdAt.trim() !== "" ? r.createdAt : new Date(0).toISOString();
  const id = typeof r.id === "string" && r.id.trim() !== "" ? r.id.trim() : `bcf-comment-${index + 1}`;
  const out: ProjectBcfComment = {
    id,
    text,
    createdAt,
  };
  if (typeof r.journalKey === "string" && r.journalKey.trim() !== "") out.journalKey = r.journalKey.trim();
  if (typeof r.title === "string" && r.title.trim() !== "") out.title = r.title.trim();
  const author = typeof r.author === "string" && r.author.trim() !== "" ? r.author.trim() : fallbackAuthor;
  out.author = author;
  if (typeof r.updatedAt === "string" && r.updatedAt.trim() !== "") out.updatedAt = r.updatedAt;
  return out;
}

/** Прочитать настройки BCF проекта с подстановкой автора по умолчанию и очисткой комментариев. */
export function readBcfSettings(project?: {
  bcf?: ProjectBcfSettings;
  executor?: string;
}): Required<Pick<ProjectBcfSettings, "author">> & { comments: ProjectBcfComment[] } {
  const fallbackAuthor = project?.executor?.trim() || BCF_DEFAULT_AUTHOR;
  const raw = project?.bcf;
  const author = typeof raw?.author === "string" && raw.author.trim() !== "" ? raw.author.trim() : fallbackAuthor;
  const rawComments = Array.isArray(raw?.comments) ? raw.comments : [];
  const comments = rawComments
    .map((c, i) => normalizeComment(c, i, author))
    .filter((c): c is ProjectBcfComment => c !== null);
  return { author, comments };
}

export function normalizeBcfSettings(settings: ProjectBcfSettings): ProjectBcfSettings {
  const normalized = readBcfSettings({ bcf: settings });
  return { author: normalized.author, comments: normalized.comments };
}
