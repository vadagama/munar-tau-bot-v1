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
        object: text.slice(0, separator.index)
          .replace(/, (квартира|коммерческое помещение|парковочное место|кладовка), /iu, ", $1 "),
        description: text.slice(separator.index + separator[0].length).trim(),
      };
    }
  }
  return { description: text };
}
