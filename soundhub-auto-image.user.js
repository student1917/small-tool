
 // ==UserScript==
 // @name         SoundHub Auto Image - Excel to ChatGPT
 // @namespace    https://soundhub.vn/
 // @version      1.0.0
 // @description  Doc Excel, chon Sheet, gui tung laptop va anh vao ChatGPT
 // @match        https://chatgpt.com/*
 // @match        https://chat.openai.com/*
 // @require      https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js
 // @require      https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (() => {
   "use strict";

   if (window.__soundhubAutoImage) return;
   window.__soundhubAutoImage = true;

   const $ = (s, root = document) => root.querySelector(s);
   const wait = ms => new Promise(r => setTimeout(r, ms));

   const state = {
     zip: null,
     book: null,
     sheet: "",
     items: [],
     index: 0,
     busy: false,
     sent: false
   };

   const xml = value =>
     new DOMParser().parseFromString(value, "application/xml");

   const elements = (node, name) =>
     Array.from(node?.getElementsByTagName("*") || [])
       .filter(x => x.localName === name);

   const attribute = (node, name) =>
     Array.from(node?.attributes || [])
       .find(a => a.localName === name)?.value || "";

   const inner = (node, name) =>
     elements(node, name)[0]?.textContent?.trim() || "";

   const escapeHtml = value =>
     String(value ?? "").replace(/[&<>"']/g, c => ({
       "&": "&amp;",
       "<": "&lt;",
       ">": "&gt;",
       '"': "&quot;",
       "'": "&#39;"
     })[c]);

   function resolvePath(base, target) {
     if (target.startsWith("/")) {
       return target.slice(1);
     }

     const parts = base.split("/").slice(0, -1)
       .concat(target.split("/"));

     const result = [];

     for (const part of parts) {
       if (part === "..") result.pop();
       else if (part && part !== ".") result.push(part);
     }

     return result.join("/");
   }

   async function readXml(path) {
     const file = state.zip.file(path);

     if (!file) {
       throw new Error("Không tìm thấy: " + path);
     }

     return xml(await file.async("string"));
   }

   async function relationships(path) {
     const parts = path.split("/");
     const filename = parts.pop();

     const relPath =
       [...parts, "_rels", filename + ".rels"].join("/");

     if (!state.zip.file(relPath)) return {};

     const relXml = await readXml(relPath);
     const result = {};

     for (const rel of elements(relXml, "Relationship")) {
       if (rel.getAttribute("TargetMode") === "External") {
         continue;
       }

       result[rel.getAttribute("Id")] = resolvePath(
         path,
         rel.getAttribute("Target") || ""
       );
     }

     return result;
   }

   async function getSheetPath(sheetName) {
     const workbook = await readXml("xl/workbook.xml");
     const rels = await relationships("xl/workbook.xml");

     const sheet = elements(workbook, "sheet")
       .find(s => s.getAttribute("name") === sheetName);

     if (!sheet) {
       throw new Error("Không tìm thấy Sheet");
     }

     const path = rels[attribute(sheet, "id")];

     if (!path) {
       throw new Error("Không tìm thấy đường dẫn Sheet");
     }

     return path;
   }

   async function getEmbeddedImages(sheetName) {
     const sheetPath = await getSheetPath(sheetName);
     const sheetXml = await readXml(sheetPath);
     const sheetRels = await relationships(sheetPath);

     const drawing = elements(sheetXml, "drawing")[0];

     if (!drawing) return new Map();

     const drawingPath = sheetRels[attribute(drawing, "id")];

     if (!drawingPath) return new Map();

     const drawingXml = await readXml(drawingPath);
     const imageRels = await relationships(drawingPath);

     const images = new Map();

     const anchors = [
       ...elements(drawingXml, "oneCellAnchor"),
       ...elements(drawingXml, "twoCellAnchor")
     ];

     for (const anchor of anchors) {
       const from = elements(anchor, "from")[0];

       if (!from) continue;

       const row = Number(inner(from, "row")) + 1;
       const col = Number(inner(from, "col")) + 1;

       // Chi lay anh o cot C
       if (col !== 3) continue;

       const blip = elements(anchor, "blip")[0];
       const imagePath = imageRels[attribute(blip, "embed")];

       if (imagePath && state.zip.file(imagePath)) {
         images.set(row, imagePath);
       }
     }

     return images;
   }

   function cleanSpecs(value) {
     return String(value || "")
       .replace(/\r\n/g, "\n")
       .split("\n")
       .filter(line => !/^\s*(giá\b|gia\b|bảo hành\b|bao hanh\b|bh\s*\d)/i.test(line))
       .join("\n")
       .trim();
   }

   // ==========================
   // GIAO DIEN
   // ==========================

   const style = document.createElement("style");

   style.textContent = `
     #sh-panel {
       position: fixed;
       right: 18px;
       bottom: 18px;
       z-index: 2147483646;
       width: 360px;
       background: #fff;
       color: #162638;
       padding: 16px;
       border-radius: 14px;
       border: 1px solid #bcd1ec;
       box-shadow: 0 8px 35px #0003;
       font: 13px/1.5 Arial,sans-serif;
     }

     #sh-panel * { box-sizing: border-box; }

     #sh-panel h3 {
       margin: 0 0 12px;
       font-size: 17px;
       color: #007bff;
     }

     #sh-panel label {
       display: block;
       margin: 10px 0 5px;
       font-weight: bold;
     }

     #sh-panel input,
     #sh-panel select {
       width: 100%;
       padding: 8px;
       border: 1px solid #bdd0e4;
       border-radius: 7px;
       background: white;
       color: #162638;
     }

     #sh-panel .buttons {
       display: flex;
       gap: 8px;
       margin-top: 12px;
     }

     #sh-panel button {
       flex: 1;
       padding: 10px 5px;
       background: #007bff;
       color: white;
       border: none;
       border-radius: 8px;
       cursor: pointer;
       font-weight: bold;
     }

     #sh-panel button:disabled {
       opacity: .45;
       cursor: not-allowed;
     }

     #sh-next { background: #14936c !important; }

     #sh-info {
       white-space: pre-wrap;
       overflow-wrap: anywhere;
       background: #eff6ff;
       border-radius: 8px;
       padding: 10px;
       margin-top: 12px;
       max-height: 180px;
       overflow-y: auto;
     }

     #sh-log {
       margin-top: 10px;
       font-size: 12px;
       color: #586779;
       white-space: pre-wrap;
       max-height: 100px;
       overflow-y: auto;
     }

     #sh-close {
       position: absolute;
       top: 5px;
       right: 8px;
       background: transparent !important;
       color: #667 !important;
       width: 28px;
     }

     #sh-launcher {
       position: fixed;
       right: 18px;
       bottom: 18px;
       z-index: 2147483646;
       border: 0;
       border-radius: 12px;
       padding: 12px 16px;
       color: white;
       background: #007bff;
       cursor: pointer;
       display: none;
     }
   `;

   document.head.appendChild(style);

   const panel = document.createElement("div");
   panel.id = "sh-panel";

   panel.innerHTML = `
     <button id="sh-close">×</button>
     <h3>SoundHub Auto Image</h3>

     <label>1. Chọn file Excel (.xlsx)</label>
     <input id="sh-file" type="file" accept=".xlsx">

     <label>2. Chọn Sheet</label>
     <select id="sh-sheet">
       <option value="">Chọn Excel trước</option>
     </select>

     <div id="sh-info">Chưa nạp dữ liệu.</div>

     <div class="buttons">
       <button id="sh-send" disabled>Gửi máy này</button>
       <button id="sh-next" disabled>Đã lưu → Tiếp</button>
     </div>

     <div id="sh-log">
       Mở đúng cuộc trò chuyện tạo infographic trước khi chạy.
     </div>
   `;

   document.body.appendChild(panel);

   const launcher = document.createElement("button");
   launcher.id = "sh-launcher";
   launcher.textContent = "SoundHub AI";
   document.body.appendChild(launcher);

   $("#sh-close", panel).onclick = () => {
     panel.style.display = "none";
     launcher.style.display = "block";
   };

   launcher.onclick = () => {
     panel.style.display = "block";
     launcher.style.display = "none";
   };

   const fileInput = $("#sh-file", panel);
   const sheetInput = $("#sh-sheet", panel);
   const info = $("#sh-info", panel);
   const logBox = $("#sh-log", panel);
   const sendBtn = $("#sh-send", panel);
   const nextBtn = $("#sh-next", panel);

   function log(message) {
     logBox.textContent = message + "\n" + logBox.textContent;
   }

   function render() {
     const item = state.items[state.index];

     if (!item) {
       info.textContent = "Đã hết danh sách!";
       sendBtn.disabled = true;
       nextBtn.disabled = true;
       return;
     }

     info.innerHTML = `
       <b>Máy ${state.index + 1}/${state.items.length}</b>
       STT: ${escapeHtml(item.stt)}
       Dòng Excel: ${item.row}

       ${escapeHtml(item.specs.slice(0, 350))}

       Ảnh: ${item.imagePath ? "✓ Có ảnh" : "✗ Thiếu ảnh"}
       Trạng thái: ${state.sent ? "Đã gửi - chờ lưu" : "Chưa gửi"}
     `;

     sendBtn.disabled =
       state.busy || state.sent || !item.imagePath;

     nextBtn.disabled = !state.sent || state.busy;
   }

   async function loadSheet() {
     const name = sheetInput.value;

     if (!name || !state.book) return;

     try {
       info.textContent = "Đang đọc Sheet và ảnh...";

       const rows = XLSX.utils.sheet_to_json(
         state.book.Sheets[name],
         {
           header: 1,
           raw: false,
           defval: ""
         }
       );

       const images = await getEmbeddedImages(name);

       state.items = rows.map((row, index) => {
         const specs = cleanSpecs(row?.[0]);
         const sttRaw = String(row?.[1] ?? "").trim();

         if (!specs || !/^\d+$/.test(sttRaw)) {
           return null;
         }

         return {
           row: index + 1,
           stt: sttRaw.padStart(2, "0"),
           specs,
           imagePath: images.get(index + 1)
         };
       }).filter(Boolean);

       state.sheet = name;
       state.index = 0;
       state.sent = false;

       log(
         `Sheet ${name}: ${state.items.length} máy, ` +
         `${state.items.filter(x => x.imagePath).length} ảnh.`
       );

       render();

     } catch (error) {
       info.textContent = "Lỗi: " + error.message;
       log(error.message);
     }
   }

   fileInput.onchange = async () => {
     const file = fileInput.files[0];

     if (!file) return;

     try {
       info.textContent = "Đang đọc Excel...";

       const data = await file.arrayBuffer();

       state.zip = await JSZip.loadAsync(data);
       state.book = XLSX.read(data, { type: "array" });

       sheetInput.replaceChildren();

       const placeholder = new Option("-- Chọn Sheet --", "");
       sheetInput.add(placeholder);

       for (const name of state.book.SheetNames) {
         sheetInput.add(new Option(name, name));
       }

       const suggested = state.book.SheetNames.find(name => {
         const rows = XLSX.utils.sheet_to_json(
           state.book.Sheets[name],
           { header: 1, defval: "" }
         );

         return rows.some(row =>
           row?.[0] &&
           /^\d+$/.test(String(row?.[1] ?? "").trim())
         );
       });

       if (suggested) {
         sheetInput.value = suggested;
         await loadSheet();
       } else {
         info.textContent = "Hãy chọn Sheet chứa laptop.";
       }

     } catch (error) {
       info.textContent = "Không đọc được Excel: " + error.message;
     }
   };

   sheetInput.onchange = loadSheet;

   // ==========================
   // GUI NOI DUNG VA ANH
   // ==========================

   function findEditor() {
     return (
       $("#prompt-textarea[contenteditable='true']") ||
       $(".ProseMirror[contenteditable='true']") ||
       $("[contenteditable='true'][data-placeholder]")
     );
   }

   async function attachImage(item) {
     const entry = state.zip.file(item.imagePath);

     if (!entry) {
       throw new Error("Không tìm thấy ảnh trong Excel");
     }

     const bytes = await entry.async("uint8array");

     const extension =
       item.imagePath.split(".").pop().toLowerCase();

     const mimeType = {
       png: "image/png",
       jpg: "image/jpeg",
       jpeg: "image/jpeg",
       webp: "image/webp"
     }[extension];

     if (!mimeType) {
       throw new Error("Định dạng ảnh không hỗ trợ: " + extension);
     }

     const imageFile = new File(
       [bytes],
       `SoundHub_${item.stt}.${extension}`,
       { type: mimeType }
     );

     let input = Array.from(
       document.querySelectorAll("input[type='file']")
     ).find(el => !el.disabled && (
       !el.accept ||
       el.accept.includes("image") ||
       el.accept.includes("*")
     ));

     if (!input) {
       const attachButton =
         $("[data-testid='composer-plus-btn']") ||
         $("button[aria-label*='Attach']") ||
         $("button[aria-label*='Đính kèm']");

       attachButton?.click();
       await wait(500);

       input = Array.from(
         document.querySelectorAll("input[type='file']")
       ).find(el => !el.disabled);
     }

     if (!input) {
       throw new Error(
         "Không tìm thấy bộ chọn tệp ChatGPT. Giao diện có thể đã thay đổi."
       );
     }

     const dt = new DataTransfer();
     dt.items.add(imageFile);

     input.files = dt.files;
     input.dispatchEvent(
       new Event("change", { bubbles: true })
     );

     await wait(1800);
   }

   function buildPrompt(item) {
     return `Tạo 1 ảnh infographic laptop SoundHub theo mẫu thiết kế đã thống nhất trong cuộc trò chuyện này.

YÊU CẦU:
- Kích thước 1254 × 1254 px.
- Nền trắng, phong cách cao cấp.
- Chừa trống hoàn toàn góc trên bên trái để ghép logo SoundHub.
- Header có logo hãng, đường phân cách dọc và tên máy.
- Dùng ảnh laptop thực tế đã đính kèm.
- Hình laptop lớn bên trái, thông số bên phải.
- Không thêm giá bán hoặc bảo hành.
- Không tự suy đoán thông số.
- Chỉ tạo một ảnh infographic cho một laptop.

THÔNG TIN LAPTOP:
${item.specs}`;
   }

   async function enterText(message) {
     const editor = findEditor();

     if (!editor) {
       throw new Error("Không tìm thấy ô nhập ChatGPT");
     }

     if (editor.textContent.trim()) {
       throw new Error(
         "Ô ChatGPT đang có nội dung. Hãy xóa hoặc gửi trước."
       );
     }

     editor.focus();

     const inserted = document.execCommand(
       "insertText",
       false,
       message
     );

     if (!inserted || !editor.textContent.includes(
       message.slice(0, 20)
     )) {
       throw new Error(
         "Không nhập được prompt. Kiểm tra giao diện ChatGPT."
       );
     }
   }

   sendBtn.onclick = async () => {
     const item = state.items[state.index];

     if (!item || state.busy || state.sent) return;

     state.busy = true;
     render();

     try {
       if (!findEditor()) {
         throw new Error("Hãy mở đúng thread ChatGPT.");
       }

       await attachImage(item);
       await enterText(buildPrompt(item));

       await wait(900);

       const button =
         $("[data-testid='send-button']") ||
         $("button[aria-label='Send prompt']") ||
         $("button[aria-label='Gửi tin nhắn']");

       if (!button || button.disabled) {
         throw new Error(
           "Không tìm thấy nút Gửi khả dụng. Kiểm tra ô soạn thảo."
         );
       }

       button.click();

       state.sent = true;

       log(
         `Đã thao tác gửi STT ${item.stt}. ` +
         "Đợi ChatGPT tạo ảnh, tải ảnh rồi bấm Tiếp."
       );

     } catch (error) {
       log("Lỗi STT " + item.stt + ": " + error.message);
       alert(
         "SoundHub Auto Image:\n" +
         error.message +
         "\n\nHãy kiểm tra ô ChatGPT trước khi thử lại."
       );
     } finally {
       state.busy = false;
       render();
     }
   };

   nextBtn.onclick = () => {
     if (!state.sent || state.busy) return;

     state.index++;
     state.sent = false;

     render();
   };

 })();
