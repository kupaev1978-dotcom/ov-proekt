/**
 * Минимальный XML-парсер и валидатор по XSD (без внешних библиотек).
 * Поддерживает подмножество XSD, используемое официальными схемами Минстроя
 * для документов в формате XML: глобальные simpleType/complexType, sequence,
 * choice, element с minOccurs/maxOccurs, extension, restriction с enumeration,
 * pattern, fractionDigits и списки (xs:list).
 */

export interface XmlNode {
  name: string;
  localName: string;
  prefix: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
  line: number;
}

export class XmlParseError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(message);
    this.name = "XmlParseError";
    this.line = line;
  }
}

function lineAt(text: string, index: number): number {
  let line = 1;
  const end = Math.min(index, text.length);
  for (let i = 0; i < end; i++) if (text.charCodeAt(i) === 10) line++;
  return line;
}

function decodeEntities(text: string, baseLine: number): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, code: string) => {
    if (code.startsWith("#x")) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith("#")) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    switch (code) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        throw new XmlParseError(`Неизвестная XML-сущность &${code}; (строка ${baseLine}).`, baseLine);
    }
  });
}

function splitName(name: string): { localName: string; prefix: string } {
  const idx = name.indexOf(":");
  return idx >= 0 ? { prefix: name.slice(0, idx), localName: name.slice(idx + 1) } : { prefix: "", localName: name };
}

/** Разобрать XML-документ в простое дерево элементов. */
export function parseXml(xml: string): XmlNode {
  let text = xml;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  let pos = 0;
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;

  const appendText = (raw: string, decoded: boolean, at: number) => {
    if (!stack.length) {
      if (raw.trim() !== "") throw new XmlParseError("Текст вне корневого элемента.", lineAt(text, at));
      return;
    }
    const value = decoded ? raw : decodeEntities(raw, lineAt(text, at));
    if (value) stack[stack.length - 1]!.text += value;
  };

  while (pos < text.length) {
    const lt = text.indexOf("<", pos);
    if (lt < 0) {
      appendText(text.slice(pos), false, pos);
      break;
    }
    if (lt > pos) appendText(text.slice(pos, lt), false, pos);
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      if (end < 0) throw new XmlParseError("Не закрыт XML-комментарий.", lineAt(text, lt));
      pos = end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      if (end < 0) throw new XmlParseError("Не закрыт CDATA-блок.", lineAt(text, lt));
      appendText(text.slice(lt + 9, end), true, lt);
      pos = end + 3;
      continue;
    }
    if (text.startsWith("<?", lt)) {
      const end = text.indexOf("?>", lt + 2);
      if (end < 0) throw new XmlParseError("Не закрыта инструкция обработки XML.", lineAt(text, lt));
      pos = end + 2;
      continue;
    }
    if (text.startsWith("<!", lt)) {
      const end = text.indexOf(">", lt + 2);
      if (end < 0) throw new XmlParseError("Не закрыта декларация XML.", lineAt(text, lt));
      pos = end + 1;
      continue;
    }
    // Найти закрывающую > с учётом кавычек в атрибутах
    let end = -1;
    let quote: string | null = null;
    for (let i = lt + 1; i < text.length; i++) {
      const ch = text[i]!;
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") {
        end = i;
        break;
      }
    }
    if (end < 0) throw new XmlParseError("Не закрыт XML-тег.", lineAt(text, lt));
    const tag = text.slice(lt + 1, end).trim();
    const line = lineAt(text, lt);
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim();
      const top = stack.pop();
      if (!top) throw new XmlParseError(`Лишний закрывающий тег </${name}>.`, line);
      if (top.name !== name) throw new XmlParseError(`Ожидался закрывающий тег </${top.name}>, получен </${name}>.`, line);
      pos = end + 1;
      continue;
    }
    const selfClosing = /\/\s*$/.test(tag);
    const body = selfClosing ? tag.replace(/\/\s*$/, "").trim() : tag;
    const nameMatch = /^([A-Za-z_][\w:.-]*)/.exec(body);
    if (!nameMatch) throw new XmlParseError("Некорректное имя XML-элемента.", line);
    const name = nameMatch[1]!;
    const attrText = body.slice(name.length);
    const attrs: Record<string, string> = {};
    const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let consumed = 0;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(attrText))) {
      const between = attrText.slice(consumed, m.index);
      if (between.trim() !== "") throw new XmlParseError(`Повреждены атрибуты элемента <${name}>.`, line);
      const attrName = m[1]!;
      if (Object.prototype.hasOwnProperty.call(attrs, attrName)) {
        throw new XmlParseError(`Повторяющийся атрибут ${attrName} в <${name}>.`, line);
      }
      attrs[attrName] = decodeEntities(m[2] ?? m[3] ?? "", line);
      consumed = attrRe.lastIndex;
    }
    if (attrText.slice(consumed).trim() !== "") {
      throw new XmlParseError(`Повреждены атрибуты элемента <${name}>.`, line);
    }
    const parts = splitName(name);
    const node: XmlNode = {
      name,
      localName: parts.localName,
      prefix: parts.prefix,
      attrs,
      children: [],
      text: "",
      line,
    };
    if (!stack.length) {
      if (root) throw new XmlParseError("В XML-документе более одного корневого элемента.", line);
      root = node;
    } else {
      stack[stack.length - 1]!.children.push(node);
    }
    if (!selfClosing) stack.push(node);
    pos = end + 1;
  }
  if (stack.length > 0) {
    throw new XmlParseError(`Не закрыт элемент <${stack[stack.length - 1]!.name}>.`, lineAt(text, text.length));
  }
  if (!root) throw new XmlParseError("XML-документ не содержит корневого элемента.", 1);
  // Декодировать накопленный текст (уже декодирован по частям; для простоты нормализуем ещё раз только сущности не нужны)
  return root;
}

export interface XsdValidationIssue {
  path: string;
  line?: number;
  message: string;
}

export interface XsdValidationOptions {
  /** Атрибуты, обязательные на корневом элементе (например, xsi:noNamespaceSchemaLocation). */
  rootAttributes?: { name: string; value: string }[];
}

export interface XsdValidationResult {
  valid: boolean;
  issues: XsdValidationIssue[];
  schemaVersion?: string;
}

interface SimpleTypeDef {
  kind: "simple";
  builtin: string;
  itemType?: SimpleTypeDef;
  enumerations?: string[];
  patterns?: RegExp[];
  fractionDigits?: number;
  minLength?: number;
  maxLength?: number;
}

interface AttributeModel {
  name: string;
  required: boolean;
  type: TypeRef | null;
}

interface ComplexTypeDef {
  kind: "complex";
  content: ModelNode | null;
  attributes: AttributeModel[];
}

type TypeDef = SimpleTypeDef | ComplexTypeDef;

type TypeRef =
  | { kind: "builtin"; name: string }
  | { kind: "named"; name: string }
  | { kind: "inline"; def: TypeDef };

interface BaseModel {
  min: number;
  max: number;
}

interface ElementModel extends BaseModel {
  kind: "element";
  name: string;
  type: TypeRef;
}

interface GroupModel extends BaseModel {
  kind: "sequence" | "choice";
  items: ModelNode[];
}

type ModelNode = ElementModel | GroupModel;

function escapeRegexText(text: string): string {
  let out = "";
  for (const ch of text) {
    if ("\\^$.*+?()[]{}|".includes(ch)) out += "\\";
    out += ch;
  }
  return out;
}

const BUILTIN_TYPES = new Set([
  "string",
  "decimal",
  "positiveInteger",
  "unsignedShort",
  "dateTime",
  "date",
  "integer",
  "boolean",
]);

function stripPrefix(name: string): string {
  return name.includes(":") ? name.slice(name.indexOf(":") + 1) : name;
}

class SchemaCompiler {
  private readonly namedSimpleNodes = new Map<string, XmlNode>();
  private readonly namedComplexNodes = new Map<string, XmlNode>();
  private readonly globalElementNodes = new Map<string, XmlNode>();
  private readonly mainElementNames: string[] = [];
  private readonly simpleCache = new Map<string, SimpleTypeDef>();
  private readonly complexCache = new Map<string, ComplexTypeDef>();
  readonly schemaVersion: string;
  readonly rootElementName: string;

  constructor(schemaRoots: XmlNode[]) {
    if (schemaRoots.length === 0) throw new Error("Не передана XSD-схема.");
    for (const schemaRoot of schemaRoots) {
      if (schemaRoot.localName !== "schema") {
        throw new Error("Корневой элемент XSD должен быть <xs:schema>.");
      }
    }
    this.schemaVersion = schemaRoots[0]!.attrs.version ?? "";
    schemaRoots.forEach((schemaRoot, rootIndex) => {
      for (const child of schemaRoot.children) {
        if (child.localName === "simpleType" && child.attrs.name) this.namedSimpleNodes.set(child.attrs.name, child);
        if (child.localName === "complexType" && child.attrs.name) this.namedComplexNodes.set(child.attrs.name, child);
        if (child.localName === "element" && child.attrs.name) {
          this.globalElementNodes.set(child.attrs.name, child);
          if (rootIndex === 0) this.mainElementNames.push(child.attrs.name);
        }
      }
    });
    if (this.mainElementNames.length === 0) {
      throw new Error("В основной XSD не найден глобальный элемент.");
    }
    this.rootElementName = this.mainElementNames[0]!;
  }

  compileRootElement(): ElementModel {
    const node = this.globalElementNodes.get(this.rootElementName);
    if (!node) throw new Error(`В XSD не найден элемент ${this.rootElementName}.`);
    return this.compileElement(node);
  }

  private occ(val: string | undefined, fallback: number): number {
    if (val === undefined) return fallback;
    if (val === "unbounded") return Number.POSITIVE_INFINITY;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
  }

  private builtinSimple(name: string): SimpleTypeDef {
    return { kind: "simple", builtin: name };
  }

  private typeRefFromString(raw: string): TypeRef {
    const clean = stripPrefix(raw);
    if (BUILTIN_TYPES.has(clean)) return { kind: "builtin", name: clean };
    return { kind: "named", name: clean };
  }

  private resolveSimpleRef(name: string): SimpleTypeDef {
    const clean = stripPrefix(name);
    if (BUILTIN_TYPES.has(clean)) return this.builtinSimple(clean);
    const cached = this.simpleCache.get(clean);
    if (cached) return cached;
    const node = this.namedSimpleNodes.get(clean);
    if (!node) return this.builtinSimple("string");
    return this.compileSimple(node, clean);
  }

  private compilePattern(raw: string): RegExp {
    const flags = /\\[pP]\{/.test(raw) ? "u" : "";
    try {
      return new RegExp(`^(?:${raw})$`, flags);
    } catch {
      try {
        return new RegExp(`^(?:${raw})$`);
      } catch {
        return new RegExp(`^${escapeRegexText(raw)}$`, flags);
      }
    }
  }

  private compileSimple(node: XmlNode, cacheKey?: string): SimpleTypeDef {
    if (cacheKey) {
      const cached = this.simpleCache.get(cacheKey);
      if (cached) return cached;
    }
    const listNode = node.children.find((c) => c.localName === "list");
    let def: SimpleTypeDef;
    if (listNode) {
      def = {
        kind: "simple",
        builtin: "list",
        itemType: this.resolveSimpleRef(listNode.attrs.itemType ?? "xs:string"),
      };
    } else {
      const restriction = node.children.find((c) => c.localName === "restriction");
      if (!restriction) {
        def = this.builtinSimple("string");
      } else {
        const nestedSimple = restriction.children.find((c) => c.localName === "simpleType");
        const baseDef = nestedSimple
          ? this.compileSimple(nestedSimple)
          : this.resolveSimpleRef(restriction.attrs.base ?? "xs:string");
        def = { ...baseDef };
        if (baseDef.enumerations) def.enumerations = [...baseDef.enumerations];
        if (baseDef.patterns) def.patterns = [...baseDef.patterns];
        if (baseDef.itemType) def.itemType = baseDef.itemType;
        const enums = restriction.children.filter((c) => c.localName === "enumeration");
        if (enums.length > 0) {
          const values = enums.map((e) => e.attrs.value ?? "");
          def.enumerations = baseDef.enumerations
            ? values.filter((v) => baseDef.enumerations!.includes(v))
            : values;
        }
        const patterns = restriction.children.filter((c) => c.localName === "pattern");
        if (patterns.length > 0) {
          def.patterns = [...(def.patterns ?? []), ...patterns.map((p) => this.compilePattern(p.attrs.value ?? ""))];
        }
        const fraction = restriction.children.find((c) => c.localName === "fractionDigits");
        if (fraction?.attrs.value !== undefined) {
          const n = Number(fraction.attrs.value);
          if (Number.isFinite(n) && n >= 0) def.fractionDigits = n;
        }
        const minLength = restriction.children.find((c) => c.localName === "minLength");
        if (minLength?.attrs.value !== undefined) {
          const n = Number(minLength.attrs.value);
          if (Number.isFinite(n) && n >= 0) def.minLength = Math.max(def.minLength ?? 0, Math.floor(n));
        }
        const maxLength = restriction.children.find((c) => c.localName === "maxLength");
        if (maxLength?.attrs.value !== undefined) {
          const n = Number(maxLength.attrs.value);
          if (Number.isFinite(n) && n >= 0) {
            def.maxLength = Math.min(def.maxLength ?? Number.POSITIVE_INFINITY, Math.floor(n));
          }
        }
      }
    }
    if (cacheKey) this.simpleCache.set(cacheKey, def);
    return def;
  }

  private compileAttribute(node: XmlNode): AttributeModel {
    const name = node.attrs.name ?? "";
    const required = node.attrs.use === "required";
    let type: TypeRef | null = null;
    if (node.attrs.type) {
      type = this.typeRefFromString(node.attrs.type);
    } else {
      const st = node.children.find((c) => c.localName === "simpleType");
      if (st) type = { kind: "inline", def: this.compileSimple(st) };
    }
    return { name, required, type };
  }

  private compileComplex(node: XmlNode, cacheKey?: string): ComplexTypeDef {
    if (cacheKey) {
      const cached = this.complexCache.get(cacheKey);
      if (cached) return cached;
    }
    const cc = node.children.find((c) => c.localName === "complexContent");
    let content: ModelNode | null = null;
    let attributes: AttributeModel[] = node.children
      .filter((c) => c.localName === "attribute")
      .map((c) => this.compileAttribute(c));
    if (cc) {
      const ext = cc.children.find((c) => c.localName === "extension");
      if (ext) {
        const baseName = ext.attrs.base ?? "";
        const baseDef = this.resolveComplexRef(baseName);
        const extModelNode = ext.children.find(
          (c) => c.localName === "sequence" || c.localName === "choice" || c.localName === "all",
        );
        const extModel = extModelNode ? this.compileModel(extModelNode) : null;
        if (baseDef.content && extModel) {
          content = { kind: "sequence", min: 1, max: 1, items: [baseDef.content, extModel] };
        } else {
          content = extModel ?? baseDef.content;
        }
        const extAttrs = ext.children.filter((c) => c.localName === "attribute").map((c) => this.compileAttribute(c));
        attributes = [...baseDef.attributes, ...attributes, ...extAttrs];
      }
    } else {
      const modelNode = node.children.find(
        (c) => c.localName === "sequence" || c.localName === "choice" || c.localName === "all",
      );
      if (modelNode) content = this.compileModel(modelNode);
    }
    const def: ComplexTypeDef = { kind: "complex", content, attributes };
    if (cacheKey) this.complexCache.set(cacheKey, def);
    return def;
  }

  private resolveComplexRef(name: string): ComplexTypeDef {
    const clean = stripPrefix(name);
    const cached = this.complexCache.get(clean);
    if (cached) return cached;
    const node = this.namedComplexNodes.get(clean);
    if (!node) return { kind: "complex", content: null, attributes: [] };
    return this.compileComplex(node, clean);
  }

  private compileModel(node: XmlNode): ModelNode {
    const min = this.occ(node.attrs.minOccurs, 1);
    const max = this.occ(node.attrs.maxOccurs, 1);
    if (node.localName === "sequence" || node.localName === "choice" || node.localName === "all") {
      const items: ModelNode[] = [];
      for (const child of node.children) {
        if (["element", "sequence", "choice", "all"].includes(child.localName)) {
          items.push(this.compileModel(child));
        }
      }
      return {
        kind: node.localName === "choice" ? "choice" : "sequence",
        min,
        max,
        items,
      };
    }
    return this.compileElement(node);
  }

  private compileElement(node: XmlNode): ElementModel {
    const min = this.occ(node.attrs.minOccurs, 1);
    const max = this.occ(node.attrs.maxOccurs, 1);
    if (node.attrs.ref) {
      const refName = stripPrefix(node.attrs.ref);
      const target = this.globalElementNodes.get(refName);
      if (!target) throw new Error(`В XSD не найден элемент ${refName}.`);
      const compiled = this.compileElement(target);
      return { ...compiled, min, max };
    }
    const name = node.attrs.name ?? "";
    let type: TypeRef;
    if (node.attrs.type) {
      type = this.typeRefFromString(node.attrs.type);
    } else {
      const st = node.children.find((c) => c.localName === "simpleType");
      const ct = node.children.find((c) => c.localName === "complexType");
      if (st) type = { kind: "inline", def: this.compileSimple(st) };
      else if (ct) type = { kind: "inline", def: this.compileComplex(ct) };
      else type = { kind: "builtin", name: "string" };
    }
    return { kind: "element", name, min, max, type };
  }

  resolveType(ref: TypeRef): TypeDef {
    if (ref.kind === "inline") return ref.def;
    if (ref.kind === "builtin") return this.builtinSimple(ref.name);
    const named = ref.name;
    if (this.namedSimpleNodes.has(named)) return this.resolveSimpleRef(named);
    if (this.namedComplexNodes.has(named)) return this.resolveComplexRef(named);
    if (BUILTIN_TYPES.has(named)) return this.builtinSimple(named);
    return { kind: "complex", content: null, attributes: [] };
  }
}

function checkSimple(def: SimpleTypeDef, rawValue: string, path: string, line: number | undefined, issues: XsdValidationIssue[]): boolean {
  if (def.builtin === "list") {
    const trimmed = rawValue.trim();
    const items = trimmed === "" ? [] : trimmed.split(/\s+/);
    if (items.length === 0) return true;
    const itemType = def.itemType ?? { kind: "simple" as const, builtin: "string" };
    let ok = true;
    for (const item of items) {
      const before = issues.length;
      if (!checkSimple(itemType, item, path, line, issues)) ok = false;
      if (issues.length > before) {
        const last = issues[issues.length - 1]!;
        last.message = `Элемент списка «${item}»: ${last.message}`;
      }
    }
    return ok;
  }
  const value = rawValue.trim();
  let error: string | null = null;
  switch (def.builtin) {
    case "string":
      error = null;
      break;
    case "decimal":
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) error = "ожидалось десятичное число";
      else if (def.fractionDigits !== undefined) {
        const frac = (value.split(".")[1] ?? "").replace(/0+$/, "");
        if (frac.length > def.fractionDigits) error = `число знаков после запятой не должно превышать ${def.fractionDigits}`;
      }
      break;
    case "positiveInteger":
      if (!/^\+?\d+$/.test(value) || Number(value) <= 0) error = "ожидалось целое положительное число";
      break;
    case "unsignedShort": {
      if (!/^\+?\d+$/.test(value)) error = "ожидалось целое число";
      else {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0 || n > 65535) error = "ожидалось число в диапазоне 0…65535";
      }
      break;
    }
    case "integer":
      if (!/^[+-]?\d+$/.test(value)) error = "ожидалось целое число";
      break;
    case "boolean":
      if (!/^(true|false|1|0)$/.test(value)) error = "ожидалось логическое значение true/false";
      break;
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`))) {
        error = "ожидалась дата в формате ГГГГ-ММ-ДД";
      }
      break;
    case "dateTime":
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
        !Number.isFinite(Date.parse(value))
      ) {
        error = "ожидалась дата и время ISO 8601 с часовым поясом";
      }
      break;
    default:
      error = null;
  }
  if (error === null && def.builtin === "string") {
    const len = Array.from(rawValue).length;
    if (def.minLength !== undefined && len < def.minLength) {
      error = `длина строки меньше допустимой (минимум ${def.minLength})`;
    } else if (def.maxLength !== undefined && len > def.maxLength) {
      error = `длина строки превышает допустимую (максимум ${def.maxLength})`;
    }
  }
  if (error === null && def.enumerations && def.enumerations.length > 0) {
    if (!def.enumerations.includes(rawValue)) {
      error = `значение отсутствует в перечне допустимых: ${def.enumerations.join(", ")}`;
    }
  }
  if (error === null && def.patterns) {
    for (const re of def.patterns) {
      if (!re.test(rawValue)) {
        error = "значение не соответствует шаблону XSD";
        break;
      }
    }
  }
  if (error !== null) {
    issues.push({
      path,
      line,
      message: `Значение «${rawValue.length > 80 ? `${rawValue.slice(0, 80)}…` : rawValue}»: ${error}.`,
    });
    return false;
  }
  return true;
}

function elementPath(parentPath: string, child: XmlNode, index: number): string {
  return `${parentPath}/${child.name}${index > 1 ? `[${index}]` : ""}`;
}

function canStart(node: ModelNode, tagName: string): boolean {
  if (node.kind === "element") return node.name === tagName;
  if (node.kind === "choice") return node.items.some((item) => canStart(item, tagName));
  for (const item of node.items) {
    if (canStart(item, tagName)) return true;
    if (item.min > 0) return false;
  }
  return false;
}

function firstNames(node: ModelNode, out: Set<string>): void {
  if (node.kind === "element") {
    out.add(node.name);
    return;
  }
  if (node.kind === "choice") {
    for (const item of node.items) firstNames(item, out);
    return;
  }
  for (const item of node.items) {
    firstNames(item, out);
    if (item.min > 0) return;
  }
}

function expectedText(node: ModelNode): string {
  const names = new Set<string>();
  firstNames(node, names);
  return [...names].map((n) => `<${n}>`).join(" или ");
}

function formatIssue(path: string, line: number | undefined, message: string): string {
  return `${line ? `строка ${line}, ` : ""}${path}: ${message}`;
}

export function formatXsdIssues(issues: XsdValidationIssue[]): string[] {
  return issues.map((i) => formatIssue(i.path, i.line, i.message));
}

class XmlValidator {
  readonly issues: XsdValidationIssue[] = [];

  constructor(private readonly schema: SchemaCompiler) {}

  validateRoot(root: XmlNode, opts: XsdValidationOptions = {}): void {
    if (root.localName !== this.schema.rootElementName) {
      this.issues.push({
        path: "/",
        line: root.line,
        message: `Корневой элемент должен быть <${this.schema.rootElementName}>, получен <${root.name}>.`,
      });
      return;
    }
    for (const req of opts.rootAttributes ?? []) {
      if (root.attrs[req.name] !== req.value) {
        this.issues.push({
          path: `/${root.name}`,
          line: root.line,
          message: `Атрибут ${req.name} должен иметь значение «${req.value}».`,
        });
      }
    }
    const model = this.schema.compileRootElement();
    this.validateElement(root, model, `/${root.name}`);
  }

  private validateAttributes(el: XmlNode, path: string, declared: AttributeModel[]): void {
    const byName = new Map(declared.map((a) => [a.name, a]));
    for (const [name, value] of Object.entries(el.attrs)) {
      if (name === "xmlns" || name.startsWith("xmlns:") || name.startsWith("xsi:")) continue;
      const decl = byName.get(name);
      if (!decl) {
        this.issues.push({
          path,
          line: el.line,
          message: `Недопустимый атрибут ${name}: он не определён в XSD для этого элемента.`,
        });
        continue;
      }
      if (decl.type) {
        const def = this.schema.resolveType(decl.type);
        if (def.kind === "simple") checkSimple(def, value, `${path}/@${name}`, el.line, this.issues);
      }
    }
    for (const a of declared) {
      if (a.required && !Object.prototype.hasOwnProperty.call(el.attrs, a.name)) {
        this.issues.push({
          path,
          line: el.line,
          message: `Обязательный атрибут ${a.name} отсутствует.`,
        });
      }
    }
  }

  private validateElement(el: XmlNode, model: ElementModel, path: string): void {
    if (el.localName !== model.name) {
      this.issues.push({
        path,
        line: el.line,
        message: `Ожидался элемент <${model.name}>, получен <${el.name}>.`,
      });
      return;
    }
    const type = this.schema.resolveType(model.type);
    if (type.kind === "simple") {
      this.validateAttributes(el, path, []);
      if (el.children.length > 0) {
        this.issues.push({
          path,
          line: el.line,
          message: `Элемент <${el.name}> не должен содержать дочерних элементов.`,
        });
        return;
      }
      checkSimple(type, el.text, path, el.line, this.issues);
      return;
    }
    this.validateAttributes(el, path, type.attributes);
    if (el.text.trim() !== "") {
      this.issues.push({
        path,
        line: el.line,
        message: `Текстовое содержимое в <${el.name}> не допускается (ожидаются дочерние элементы).`,
      });
    }
    if (!type.content) {
      if (el.children.length > 0) {
        for (let i = 0; i < el.children.length; i++) {
          const child = el.children[i]!;
          const idx = countPrev(el.children, i, child.name);
          this.issues.push({
            path: elementPath(path, child, idx),
            line: child.line,
            message: `Неожиданный элемент <${child.name}>: тип <${el.name}> не содержит дочерних элементов.`,
          });
        }
      }
      return;
    }
    const state = { pos: 0 };
    this.validateNode(type.content, el.children, state, path);
    if (state.pos < el.children.length) {
      const child = el.children[state.pos]!;
      const idx = countPrev(el.children, state.pos, child.name);
      this.issues.push({
        path: elementPath(path, child, idx),
        line: child.line,
        message: `Неожиданный элемент <${child.name}>; ожидались: ${expectedText(type.content)}.`,
      });
    }
  }

  private validateNode(node: ModelNode, children: XmlNode[], state: { pos: number }, parentPath: string): boolean {
    let count = 0;
    while (count < node.max) {
      if (state.pos >= children.length) break;
      const next = children[state.pos]!;
      if (!canStart(node, next.localName)) break;
      const before = state.pos;
      const ok = this.validateSingle(node, children, state, parentPath);
      if (!ok) return false;
      count++;
      if (state.pos === before) break;
    }
    if (count < node.min) {
      const cur = children[state.pos];
      this.issues.push({
        path: cur ? elementPath(parentPath, cur, countPrev(children, state.pos, cur.name)) : parentPath,
        line: cur?.line,
        message: `Ожидался элемент ${expectedText(node)}${cur ? `, получен <${cur.name}>` : ""}.`,
      });
      return false;
    }
    return true;
  }

  private validateSingle(node: ModelNode, children: XmlNode[], state: { pos: number }, parentPath: string): boolean {
    if (node.kind === "element") {
      const child = children[state.pos];
      if (!child) {
        this.issues.push({ path: parentPath, message: `Ожидался элемент <${node.name}>.` });
        return false;
      }
      if (child.localName !== node.name) {
        this.issues.push({
          path: elementPath(parentPath, child, countPrev(children, state.pos, child.name)),
          line: child.line,
          message: `Ожидался элемент <${node.name}>, получен <${child.name}>.`,
        });
        return false;
      }
      const idx = countPrev(children, state.pos, child.name);
      state.pos++;
      const before = this.issues.length;
      this.validateElement(child, node, elementPath(parentPath, child, idx));
      return this.issues.length === before;
    }
    if (node.kind === "sequence") {
      for (const item of node.items) {
        if (!this.validateNode(item, children, state, parentPath)) return false;
      }
      return true;
    }
    const child = children[state.pos];
    if (!child) {
      this.issues.push({ path: parentPath, message: `Ожидался один из элементов: ${expectedText(node)}.` });
      return false;
    }
    const chosen = node.items.find((item) => canStart(item, child.localName));
    if (!chosen) {
      this.issues.push({
        path: elementPath(parentPath, child, countPrev(children, state.pos, child.name)),
        line: child.line,
        message: `Неожиданный элемент <${child.name}>; ожидались: ${expectedText(node)}.`,
      });
      return false;
    }
    return this.validateNode(chosen, children, state, parentPath);
  }
}

function countPrev(children: XmlNode[], index: number, name: string): number {
  let count = 1;
  for (let i = 0; i < index; i++) if (children[i]?.name === name) count++;
  return count;
}

/** Проверить XML-документ по набору XSD-схем (основная схема первая; импорты передаются следом). */
export function validateXmlAgainstXsdBundle(
  xml: string,
  xsdTexts: string[],
  opts: XsdValidationOptions = {},
): XsdValidationResult {
  let root: XmlNode;
  try {
    root = parseXml(xml);
  } catch (e) {
    return {
      valid: false,
      issues: [{ path: "/", message: e instanceof Error ? e.message : String(e) }],
    };
  }
  const schemaRoots: XmlNode[] = [];
  for (const xsd of xsdTexts) {
    try {
      schemaRoots.push(parseXml(xsd));
    } catch (e) {
      return {
        valid: false,
        issues: [{ path: "/", message: `Не удалось разобрать XSD: ${e instanceof Error ? e.message : String(e)}` }],
      };
    }
  }
  let compiler: SchemaCompiler;
  try {
    compiler = new SchemaCompiler(schemaRoots);
  } catch (e) {
    return {
      valid: false,
      issues: [{ path: "/", message: `Ошибка XSD: ${e instanceof Error ? e.message : String(e)}` }],
    };
  }
  const validator = new XmlValidator(compiler);
  validator.validateRoot(root, opts);
  return {
    valid: validator.issues.length === 0,
    issues: validator.issues,
    schemaVersion: compiler.schemaVersion,
  };
}

/** Проверить XML-документ по XSD-схеме (поддерживаемое подмножество XSD). */
export function validateXmlAgainstXsd(
  xml: string,
  xsd: string,
  opts: XsdValidationOptions = {},
): XsdValidationResult {
  return validateXmlAgainstXsdBundle(xml, [xsd], opts);
}
