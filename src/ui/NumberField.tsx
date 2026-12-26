import { useEffect, useState } from "react";

/** Числовое поле ввода с русской запятой и отложенным применением. */
export default function NumberField({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  hint?: string;
}) {
  const [text, setText] = useState(() => String(value).replace(".", ","));
  useEffect(() => {
    const parsed = Number(text.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(parsed) || Math.abs(parsed - value) > 1e-9) setText(String(value).replace(".", ","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label title={hint}>
      {label}
      <input
        value={text}
        inputMode="decimal"
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = Number(t.replace(/\s/g, "").replace(",", "."));
          if (t.trim() !== "" && Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => {
          const n = Number(text.replace(/\s/g, "").replace(",", "."));
          if (!Number.isFinite(n)) setText(String(value).replace(".", ","));
        }}
      />
    </label>
  );
}
