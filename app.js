const STORAGE_KEY = "latte-log-v1";

const state = {
  monthCursor: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  records: loadRecords(),
};

const $ = (id) => document.getElementById(id);
const calendarGrid = $("calendarGrid");
const monthLabel = $("monthLabel");
const template = $("dayCellTemplate");
const checkinDialog = $("checkinDialog");
const detailDialog = $("detailDialog");
const exportDialog = $("exportDialog");
let selectedDetailDate = null;

render();
bindEvents();
registerSW();

function bindEvents() {
  $("prevMonth").addEventListener("click", () => shiftMonth(-1));
  $("nextMonth").addEventListener("click", () => shiftMonth(1));
  $("openCheckin").addEventListener("click", () => openCheckin());
  $("cancelCheckin").addEventListener("click", () => checkinDialog.close());
  $("closeDetail").addEventListener("click", () => detailDialog.close());
  $("editFromDetail").addEventListener("click", () => {
    detailDialog.close();
    openCheckin(selectedDetailDate);
  });
  $("exportBtn").addEventListener("click", () => exportDialog.showModal());
  $("closeExport").addEventListener("click", () => exportDialog.close());
  $("exportGrid").addEventListener("click", () => exportMonth("grid"));
  $("exportLong").addEventListener("click", () => exportMonth("long"));

  $("checkinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveCheckin();
  });

  let touchStartX = 0;
  let touchEndX = 0;
  $("calendarContainer").addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches[0].clientX;
  });
  $("calendarContainer").addEventListener("touchend", (e) => {
    touchEndX = e.changedTouches[0].clientX;
    const delta = touchEndX - touchStartX;
    if (Math.abs(delta) > 50) {
      shiftMonth(delta > 0 ? -1 : 1);
    }
  });
}

function render() {
  const y = state.monthCursor.getFullYear();
  const m = state.monthCursor.getMonth();
  monthLabel.textContent = `${y}-${String(m + 1).padStart(2, "0")}`;

  calendarGrid.innerHTML = "";
  const first = new Date(y, m, 1);
  const startWeekday = first.getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const prevMonthDays = new Date(y, m, 0).getDate();

  for (let i = 0; i < 42; i += 1) {
    const node = template.content.firstElementChild.cloneNode(true);
    const dayNumber = node.querySelector(".day-number");
    const thumb = node.querySelector(".day-thumb");
    const placeholder = node.querySelector(".placeholder");

    let cellDate;
    let displayDay;

    if (i < startWeekday) {
      displayDay = prevMonthDays - startWeekday + i + 1;
      cellDate = new Date(y, m - 1, displayDay);
      node.disabled = true;
      node.style.opacity = "0.45";
    } else if (i >= startWeekday + daysInMonth) {
      displayDay = i - startWeekday - daysInMonth + 1;
      cellDate = new Date(y, m + 1, displayDay);
      node.disabled = true;
      node.style.opacity = "0.45";
    } else {
      displayDay = i - startWeekday + 1;
      cellDate = new Date(y, m, displayDay);
      node.classList.add("in-month");
    }

    const key = fmtDate(cellDate);
    dayNumber.textContent = String(displayDay);
    const record = state.records[key];

    if (record) {
      thumb.src = record.thumb;
      thumb.hidden = false;
      placeholder.hidden = true;
      node.addEventListener("click", () => openDetail(key));
    } else if (!node.disabled) {
      node.addEventListener("click", () => openCheckin(key));
    }

    calendarGrid.appendChild(node);
  }
}

function openCheckin(dateStr = fmtDate(new Date())) {
  const today = fmtDate(new Date());
  const checkinDate = $("checkinDate");
  const noteInput = $("noteInput");
  const imageInput = $("imageInput");

  checkinDate.max = today;
  checkinDate.value = dateStr > today ? today : dateStr;

  const existing = state.records[checkinDate.value];
  noteInput.value = existing?.note || "";
  imageInput.value = "";

  checkinDialog.showModal();
}

async function saveCheckin() {
  const date = $("checkinDate").value;
  const note = $("noteInput").value.trim();
  const file = $("imageInput").files?.[0];
  const today = fmtDate(new Date());

  if (!date || date > today) {
    alert("不能选择未来日期。");
    return;
  }
  if (!file && !state.records[date]) {
    alert("请上传图片。");
    return;
  }

  let original = state.records[date]?.original;
  let thumb = state.records[date]?.thumb;
  if (file) {
    original = await compressImage(file, 1600, 0.82);
    thumb = await compressImage(file, 260, 0.75);
  }

  state.records[date] = {
    date,
    note,
    original,
    thumb,
    updatedAt: new Date().toISOString(),
  };
  persistRecords();
  checkinDialog.close();
  render();
}

function openDetail(date) {
  const record = state.records[date];
  if (!record) {
    return;
  }
  selectedDetailDate = date;
  $("detailDate").textContent = date;
  $("detailImage").src = record.original;
  $("detailNote").textContent = record.note || "（无备注）";
  $("detailUpdated").textContent = `最后更新：${new Date(record.updatedAt).toLocaleString()}`;
  detailDialog.showModal();
}

async function exportMonth(mode = "grid") {
  const y = state.monthCursor.getFullYear();
  const m = state.monthCursor.getMonth();
  const records = Object.values(state.records)
    .filter((r) => {
      const d = new Date(`${r.date}T00:00:00`);
      return d.getFullYear() === y && d.getMonth() === m;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!records.length) {
    alert("当前月份暂无可导出图片。");
    return;
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  if (mode === "grid") {
    const picked = records.slice(-9);
    const size = 360;
    canvas.width = size * 3;
    canvas.height = size * 3 + 80;
    ctx.fillStyle = "#fffaf5";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#6b4f3b";
    ctx.font = "bold 36px sans-serif";
    ctx.fillText(`${y}-${String(m + 1).padStart(2, "0")} Latte Log`, 24, 52);

    for (let i = 0; i < picked.length; i += 1) {
      const img = await loadImage(picked[i].thumb || picked[i].original);
      const row = Math.floor(i / 3);
      const col = i % 3;
      ctx.drawImage(img, col * size, row * size + 80, size, size);
    }
  } else {
    const width = 900;
    const cellH = 360;
    canvas.width = width;
    canvas.height = 120 + records.length * cellH;
    ctx.fillStyle = "#fffaf5";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#6b4f3b";
    ctx.font = "bold 40px sans-serif";
    ctx.fillText(`${y}-${String(m + 1).padStart(2, "0")} Latte Log`, 28, 64);

    for (let i = 0; i < records.length; i += 1) {
      const img = await loadImage(records[i].original);
      const yPos = 100 + i * cellH;
      ctx.drawImage(img, 30, yPos, width - 60, cellH - 20);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(30, yPos + cellH - 64, 220, 44);
      ctx.fillStyle = "#fff";
      ctx.font = "24px sans-serif";
      ctx.fillText(records[i].date, 44, yPos + cellH - 34);
    }
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const url = URL.createObjectURL(blob);
  const link = $("downloadLink");
  link.href = url;
  link.download = `latte-log-${y}-${String(m + 1).padStart(2, "0")}-${mode}.png`;
  link.textContent = "点击下载导出图片";
  link.hidden = false;
}

function shiftMonth(delta) {
  state.monthCursor = new Date(state.monthCursor.getFullYear(), state.monthCursor.getMonth() + delta, 1);
  render();
}

function fmtDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function loadRecords() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}

function persistRecords() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.records));
}

function compressImage(file, maxSize = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const ratio = Math.min(maxSize / img.width, maxSize / img.height, 1);
        const w = Math.round(img.width * ratio);
        const h = Math.round(img.height * ratio);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/webp", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function registerSW() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}
