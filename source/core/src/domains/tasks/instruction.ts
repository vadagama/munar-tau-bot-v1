function addressKey(text: string) {
  return text.trim().toLowerCase().replace(/[,\s]+/gu, " ");
}

export function taskLocation(address: string, location: unknown) {
  const detail = String(location ?? "").trim();
  if (addressKey(address) === addressKey(detail)) return address;
  return [address, detail].filter(Boolean).join(", ");
}

// Старые задания содержат обе записи адреса в первом абзаце инструкции.
function existingLocation(text: string) {
  for (const comma of text.matchAll(/,/gu)) {
    const first = text.slice(0, comma.index).trim();
    if (first && addressKey(first) === addressKey(text.slice(comma.index + 1))) return first;
  }
  return text;
}

export function taskInstruction(task: {
  instruction?: string | null;
  request_id?: string | null;
  template_id?: unknown;
  title?: string | null;
} | null) {
  const text = task?.instruction?.trim() ?? "";
  // При запуске работ из обращения сервер сохраняет объект первым абзацем.
  if (task?.request_id && !task.template_id && /^Обращение З-\d+(?:-\d+)?$/u.test(task.title ?? "")) {
    const separator = /\r?\n\r?\n/.exec(text);
    if (separator) {
      return {
        object: existingLocation(text.slice(0, separator.index))
          .replace(/, (квартира|коммерческое помещение|парковочное место|кладовка), /iu, ", $1 "),
        description: text.slice(separator.index + separator[0].length).trim(),
      };
    }
  }
  return { description: text };
}
