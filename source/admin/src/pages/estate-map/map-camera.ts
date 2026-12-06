// Все координаты камеры заданы в пикселях исходной карты.
export function attachMapCamera(svg: SVGSVGElement) {
  const home = { x: 1615, y: 1090 };
  let center = { ...home };
  let zoom = 1;
  let scale = 1;
  let gesture: { id: number; x: number; y: number; startX: number; startY: number } | null = null;
  let dragged = false;

  function render() {
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return;
    scale = Math.max(Math.min(width / 3000, height / 1990), width / 7672, height / 4288) * zoom;
    const w = width / scale, h = height / scale;
    const left = Math.max(-2354, Math.min(5318 - w, center.x - w / 2));
    const top = Math.max(-318, Math.min(3970 - h, center.y - h / 2));
    center = { x: left + w / 2, y: top + h / 2 };
    svg.setAttribute("viewBox", [left, top, w, h].join(" "));
  }

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  svg.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: center.x, startY: center.y };
    dragged = false;
    // Захват на исходном элементе сохраняет обычный клик по ссылке корпуса.
    (event.target as Element).setPointerCapture(event.pointerId);
  }, options);
  svg.addEventListener("pointermove", event => {
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (!dragged && Math.hypot(dx, dy) < 4) return;
    dragged = true;
    svg.dataset.dragging = "true";
    center = { x: gesture.startX - dx / scale, y: gesture.startY - dy / scale };
    render();
  }, options);
  function finish(event: PointerEvent) {
    if (gesture?.id !== event.pointerId) return;
    gesture = null;
    delete svg.dataset.dragging;
  }
  svg.addEventListener("pointerup", finish, options);
  svg.addEventListener("pointercancel", finish, options);
  svg.addEventListener("lostpointercapture", finish, options);
  svg.addEventListener("dragstart", event => event.preventDefault(), options);
  svg.addEventListener("click", event => {
    if (dragged && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
    dragged = false;
  }, { ...options, capture: true });

  const observer = new ResizeObserver(render);
  observer.observe(svg);
  render();
  return {
    reveal(point: { x: number; y: number }) {
      const box = svg.getBoundingClientRect();
      if (!box.width || !box.height) return;
      if (Math.abs(point.x - center.x) < box.width / (2 * scale) - 100 &&
          Math.abs(point.y - center.y) < box.height / (2 * scale) - 100) return;
      center = { ...point };
      render();
    },
    setZoom(value: number, reset = false) {
      zoom = value;
      if (reset) center = { ...home };
      render();
    },
    dispose() {
      observer.disconnect();
      listeners.abort();
    },
  };
}
