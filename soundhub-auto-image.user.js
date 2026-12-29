
 // ==UserScript==
 // @name         SoundHub Auto Image - Excel to ChatGPT
 // @namespace    https://soundhub.vn/
 // @version      1.1.0
 // @description  Read Excel embedded images, send one laptop at a time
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
   const $$ = (s, root = document) => [...root.querySelectorAll(s)];
   const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

   const state = {
     zip: null,
     book: null,
     items: [],
     index: 0,
     busy: false,
     sent: false,
     prepared: false,
     sheet: ""
   };

   // ============================
   // EXCEL / XML
   // ============================

   const parseXml = str =>
     new DOMParser().parseFromString(str, "application/xml");

   const nodes = (root, name) =>
     [...(root?.getElementsByTagName("*") || [])]
       .filter(el => el.localName === name);

   const attr = (el, name) =>
     [...(el?.attributes || [])]
       .find(a => a.localName === name)?.value || "";

   const childText = (root, name) =>
     nodes(root, name)[0]?.textContent?.trim() || "";

   function escapeHtml(str) {
     return String(str ?? "").replace(/[&<>"']/g, c => ({
       "&": "&amp;",
       "<": "&lt;",
       ">": "&gt;",
       '"': "&quot;",
       "'": "&#39;"
     })[c]);
   }

   function resolvePath(base, target) {
     const path = target.startsWith("/")
       ? target.slice(1).split("/")
       : [...base.split("/").slice(0, -1), ...target.split("/")];

     const result = [];

     for (const part of path) {
       if (part === "..") result.pop();
       else if (part && part !== ".") result.push(part);
     }

     return result.join("/");
   }

   async function readXml(path) {
     const entry = state.zip.file(path);
     if (!entry) throw new Error("Thiếu file Excel nội bộ: " + path);
     return parseXml(await entry.async("string"));
   }

   async function getRelationships(path) {
     const pieces = path.split("/");
     const filename = pieces.pop();

     const relPath = [
       ...pieces,
       "_rels",
       filename + ".rels"
     ].join("/");

     if (!state.zip.file(relPath)) return {};

     const doc = await readXml(relPath);
     const result = {};

     for (const rel of nodes(doc, "Relationship")) {
       if (rel.getAttribute("TargetMode") === "External") continue;

       result[rel.getAttribute("Id")] = resolvePath(
         path,
         rel.getAttribute("Target") || ""
       );
     }

     return result;
   }

   async function getSheetPath(sheetName) {
     const workbook = await readXml("xl/workbook.xml");
     const rels = await getRelationships("xl/workbook.xml");

     const sheet = nodes(workbook, "sheet")
       .find(el => el.getAttribute("name") === sheetName);

     if (!sheet) throw new Error("Không tìm thấy Sheet: " + sheetName);

     const sheetPath = rels[attr(sheet, "id")];

     if (!sheetPath) {
       throw new Error("Không xác định được đường dẫn Sheet");
     }

     return sheetPath;
   }

   async function getEmbeddedImages(sheetName) {
     const sheetPath = await getSheetPath(sheetName);
     const sheetXml = await readXml(sheetPath);
     const sheetRels = await getRelationships(sheetPath);

     const imageMap = new Map();
     const drawings = nodes(sheetXml, "drawing");

     for (const drawing of drawings) {
       const drawingPath = sheetRels[attr(drawing, "id")];
       if (!drawingPath) continue;

       const drawingXml = await readXml(drawingPath);
       const imageRels = await getRelationships(drawingPath);

       const anchors = [
         ...nodes(drawingXml, "oneCellAnchor"),
         ...nodes(drawingXml, "twoCellAnchor")
       ];

       for (const anchor of anchors) {
         const from = nodes(anchor, "from")[0];
         if (!from) continue;

         const row = Number(childText(from, "row")) + 1;
         const col = Number(childText(from, "col")) + 1;

         // Chỉ lấy ảnh neo tại cột C
         if (col !== 3) continue;

         const blip = nodes(anchor, "blip")[0];
         const imagePath = imageRels[attr(blip, "embed")];

         if (imagePath && state.zip.file(imagePath)) {
           if (!imageMap.has(row)) {
             imageMap.set(row, imagePath);
           }
         }
       }
     }

     return imageMap;
   }

   function cleanSpecs(value) {
     const lines = String(value ?? "")
       .replace(/\r\n?/g, "\n")
       .split("\n");

     return lines
       .filter(line => {
         const text = line.trim().toLowerCase();

         return !(
           /^(giá|gia|giá bán|bảo hành|bao hanh)\s*[:：]?/i.test(text) ||
           /^bh\s*[:：]?\s*\d/i.test(text)
         );
       })
       .join("\n")
       .trim();
   }

   // ============================
   // USER INTERFACE
   // ============================

   const style = document.createElement("style");

   style.textContent = `
     #sh-panel {
       position: fixed;
       right: 18px;
       bottom: 18px;
       z-index: 2147483646;
       width: 370px;
       max-width: calc(100vw - 36px);
       background: #fff;
       color: #172b43;
       border: 1px solid #bcd1ed;
       border-radius: 15px;
       padding: 15px;
       box-shadow: 0 10px 40px #0004;
       font: 13px/1.5 Arial, sans-serif;
     }
     #sh-panel * { box-sizing: border-box; }
     #sh-panel h3 {
       color: #007bff;
       font-size: 17px;
       margin: 0 25px 10px 0;
     }
     #sh-panel label {
       display: block;
       font-weight: bold;
       margin: 10px 0 5px;
     }
     #sh-panel select,
     #sh-panel input[type=file] {
       display: block;
       width: 100%;
       padding: 8px;
       border: 1px solid #c0d2e7;
       border-radius: 7px;
       background: #fff;
       color: #172b43;
     }
     #sh-panel button {
       background: #007bff;
       color: #fff;
       border: 0;
       border-radius: 8px;
       cursor: pointer;
       padding: 9px 8px;
       font-weight: bold;
       font-size: 12px;
     }
     #sh-panel button:disabled {
       opacity: .4;
       cursor: not-allowed;
     }
     #sh-panel .sh-buttons {
       display: grid;
       grid-template-columns: 1fr 1fr;
       gap: 7px;
       margin-top: 10px;
     }
     #sh-info {
       margin-top: 12px;
       padding: 10px;
       background: #eff6ff;
       border-radius: 8px;
       white-space: pre-wrap;
       overflow-wrap: anywhere;
       max-height: 200px;
       overflow-y: auto;
     }
     #sh-log {
       margin-top: 9px;
       max-height: 95px;
       overflow-y: auto;
       white-space: pre-wrap;
       overflow-wrap: anywhere;
       font-size: 11px;
       color: #526273;
     }
     #sh-close {
       position: absolute;
       right: 8px;
       top: 6px;
       background: transparent !important;
       color: #667 !important;
     }
     #sh-launcher {
       position: fixed;
       bottom: 18px;
       right: 18px;
       z-index: 2147483646;
       background: #007bff;
       color: #fff;
       padding: 11px 15px;
       border: 0;
       border-radius: 10px;
       cursor: pointer;
       display: none;
     }
     #sh-next { background: #14936c !important; }
     #sh-manual { background: #64748b !important; }
     #sh-panel .sh-small {
       color: #64748b;
       font-size: 11px;
       margin-top: 8px;
     }
   `;

   document.head.appendChild(style);

   const panel = document.createElement("div");
   panel.id = "sh-panel";

   panel.innerHTML = `
     <button id="sh-close">×</button>
     <h3>SoundHub Auto Image v1.1</h3>

     <label>1. File Excel (.xlsx)</label>
     <input id="sh-file" type="file" accept=".xlsx">

     <label>2. Chọn Sheet chứa laptop</label>
     <select id="sh-sheet">
       <option value="">Chọn Excel trước</option>
     </select>

     <div id="sh-info">Chưa nạp dữ liệu.</div>

     <div class="sh-buttons">
       <button id="sh-send" disabled>Gửi máy này</button>
       <button id="sh-manual" disabled>Đã gửi thủ công</button>
       <button id="sh-next" disabled>Đã lưu → Tiếp</button>
       <button id="sh-prev" disabled>Quay lại máy trước</button>
     </div>

     <div class="sh-small">
       Mỗi lần chỉ gửi một máy. Sau khi ChatGPT tạo ảnh,
       bạn tải ảnh xuống rồi bấm Đã lưu → Tiếp.
     </div>

     <div id="sh-log">Mở đúng thread ChatGPT trước khi chạy.</div>
   `;

   document.body.appendChild(panel);

   const launcher = document.createElement("button");
   launcher.id = "sh-launcher";
   launcher.textContent = "SoundHub AI";
   document.body.appendChild(launcher);

   const fileInput = $("#sh-file", panel);
   const sheetInput = $("#sh-sheet", panel);
   const info = $("#sh-info", panel);
   const logBox = $("#sh-log", panel);
   const sendBtn = $("#sh-send", panel);
   const manualBtn = $("#sh-manual", panel);
   const nextBtn = $("#sh-next", panel);
   const prevBtn = $("#sh-prev", panel);

   $("#sh-close", panel).onclick = () => {
     panel.style.display = "none";
     launcher.style.display = "block";
   };

   launcher.onclick = () => {
     panel.style.display = "block";
     launcher.style.display = "none";
   };

   function log(message) {
     const time = new Date().toLocaleTimeString("vi-VN");
     logBox.textContent = `[${time}] ${message}\n` + logBox.textContent;
   }

   function render() {
     const item = state.items[state.index];

     if (!item) {
       info.textContent = state.items.length
         ? "Đã hoàn tất danh sách!"
         : "Chưa có sản phẩm hợp lệ.";

       sendBtn.disabled = true;
       manualBtn.disabled = true;
       nextBtn.disabled = true;
       prevBtn.disabled = state.index <= 0;
       return;
     }

     const status = state.sent
       ? "Đã gửi – chờ kiểm tra và lưu ảnh"
       : state.prepared
         ? "Đã chuẩn bị – kiểm tra ô soạn thảo"
         : "Chưa gửi";

     info.textContent =
       `Máy ${state.index + 1}/${state.items.length}\n` +
       `STT: ${item.stt}\n` +
       `Dòng Excel: ${item.row}\n\n` +
       `${item.specs.slice(0, 550)}\n\n` +
       `Ảnh: ${item.imagePath ? "✓ Có ảnh" : "✗ Thiếu ảnh"}\n` +
       `Trạng thái: ${status}`;

     sendBtn.disabled =
       state.busy || state.sent || state.prepared || !item.imagePath;

     manualBtn.disabled =
       state.busy || state.sent || !state.prepared;

     nextBtn.disabled = state.busy || !state.sent;
     prevBtn.disabled = state.busy || state.index === 0;
   }

   // ============================
   // LOAD EXCEL
   // ============================

   async function loadSheet() {
     const sheetName = sheetInput.value;
     if (!sheetName || !state.book) return;

     try {
       info.textContent = "Đang đọc Sheet và ảnh...";

       const worksheet = state.book.Sheets[sheetName];

       const rows = XLSX.utils.sheet_to_json(worksheet, {
         header: 1,
         range: 0,
         blankrows: true,
         raw: false,
         defval: ""
       });

       const images = await getEmbeddedImages(sheetName);

       state.items = rows.map((row, index) => {
         const specs = cleanSpecs(row?.[0]);
         const rawStt = String(row?.[1] ?? "").trim();

         if (!specs || !/^\d+$/.test(rawStt)) {
           return null;
         }

         const rowNumber = index + 1;

         return {
           row: rowNumber,
           stt: rawStt.padStart(2, "0"),
           specs,
           imagePath: images.get(rowNumber) || null
         };
       }).filter(Boolean);

       state.sheet = sheetName;
       state.index = 0;
       state.sent = false;
       state.prepared = false;
       state.busy = false;

       const imageCount = state.items
         .filter(item => item.imagePath).length;

       log(
         `Sheet "${sheetName}": ${state.items.length} máy, ` +
         `${imageCount} ảnh nhúng.`
       );

       render();

     } catch (error) {
       info.textContent = "Lỗi đọc Sheet: " + error.message;
       log("Lỗi: " + error.message);
     }
   }

   fileInput.addEventListener("change", async () => {
     const file = fileInput.files?.[0];
     if (!file) return;

     try {
       info.textContent = "Đang tải Excel...";

       const bytes = await file.arrayBuffer();

       state.zip = await JSZip.loadAsync(bytes);
       state.book = XLSX.read(bytes, { type: "array" });

       sheetInput.replaceChildren(
         new Option("-- Chọn Sheet --", "")
       );

       for (const name of state.book.SheetNames) {
         sheetInput.add(new Option(name, name));
       }

       const suggested = state.book.SheetNames.find(name => {
         const rows = XLSX.utils.sheet_to_json(
           state.book.Sheets[name],
           {
             header: 1,
             range: 0,
             blankrows: true,
             defval: ""
           }
         );

         return rows.some(row =>
           String(row?.[0] || "").trim() &&
           /^\d+$/.test(String(row?.[1] ?? "").trim())
         );
       });

       if (suggested) {
         sheetInput.value = suggested;
         await loadSheet();
       } else {
         info.textContent = "Hãy chọn Sheet chứa danh sách laptop.";
       }

     } catch (error) {
       info.textContent = "Không đọc được Excel: " + error.message;
       log(error.message);
     }
   });

   sheetInput.addEventListener("change", loadSheet);

   // ============================
   // CHATGPT
   // ============================

   function findEditor() {
     return (
       $("#prompt-textarea[contenteditable='true']") ||
       $(".ProseMirror[contenteditable='true']") ||
       $("[contenteditable='true'][data-placeholder]")
     );
   }

   function findSendButton() {
     const selectors = [
       "button[data-composer-primary-action][aria-label='Send']",
       "button[data-composer-primary-action][type='submit']",
       "button[data-composer-primary-action]",
       "button[data-testid='send-button']",
       "button[aria-label='Send prompt']",
       "button[aria-label='Send']",
       "button[aria-label='Gửi tin nhắn']"
     ];

     for (const selector of selectors) {
       const buttons = $$(selector).filter(button =>
         button.getClientRects().length > 0 &&
         !button.disabled &&
         button.getAttribute("aria-disabled") !== "true"
       );

       if (buttons.length) return buttons[0];
     }

     return null;
   }

   function buildPrompt(item) {
     return `Tạo đúng 01 ảnh infographic laptop SoundHub theo mẫu thiết kế đã thống nhất trong cuộc trò chuyện này.

YÊU CẦU:
- Kích thước hình vuông 1254 × 1254 px.
- Nền trắng, phong cách cao cấp, hiện đại.
- Chừa trống hoàn toàn vùng góc trên bên trái để ghép logo SoundHub sau.
- Header một hàng: vùng trắng góc trái, đường phân cách dọc, logo hãng lớn, đường phân cách dọc, tên máy và năm.
- Sử dụng đúng ảnh laptop thực tế đã đính kèm.
- Laptop kích thước lớn ở bên trái, cột thông số bên phải.
- Không tự thêm logo SoundHub vào ảnh.
- Không thêm giá bán hoặc chính sách bảo hành.
- Không tự suy đoán thông số chưa được cung cấp.
- Chỉ tạo một ảnh cho đúng một sản phẩm này.

THÔNG TIN LAPTOP:
${item.specs}`;
   }

   async function attachImage(item) {
     const entry = state.zip?.file(item.imagePath);

     if (!entry) {
       throw new Error("Ảnh nhúng không tồn tại trong Excel.");
     }

     const extension = item.imagePath
       .split(".")
       .pop()
       .toLowerCase();

     const mime = {
       png: "image/png",
       jpg: "image/jpeg",
       jpeg: "image/jpeg",
       webp: "image/webp"
     }[extension];

     if (!mime) {
       throw new Error("Định dạng ảnh chưa hỗ trợ: " + extension);
     }

     const bytes = await entry.async("uint8array");

     const imageFile = new File(
       [bytes],
       `SoundHub_${item.stt}.${extension}`,
       { type: mime }
     );

     let inputs = $$("input[type='file']").filter(el =>
       !el.disabled &&
       (
         !el.accept ||
         el.accept.includes("image") ||
         el.accept.includes("*")
       )
     );

     let input = inputs[0];

     if (!input) {
       const attachButton =
         $("[data-testid='composer-plus-btn']") ||
         $("button[aria-label*='Attach']") ||
         $("button[aria-label*='Đính kèm']");

       attachButton?.click();
       await sleep(600);

       inputs = $$("input[type='file']").filter(el => !el.disabled);
       input = inputs[0];
     }

     if (!input) {
       throw new Error(
         "Không tìm thấy input tải ảnh của ChatGPT."
       );
     }

     const transfer = new DataTransfer();
     transfer.items.add(imageFile);

     input.files = transfer.files;
     input.dispatchEvent(
       new Event("change", { bubbles: true })
     );

     await sleep(2000);

     log(`Đã yêu cầu đính kèm ảnh của máy ${item.stt}.`);
   }

   function enterText(message) {
     const editor = findEditor();

     if (!editor) {
       throw new Error("Không tìm thấy ô nhập ChatGPT.");
     }

     if (editor.textContent.trim()) {
       throw new Error(
         "Ô ChatGPT đang có nội dung. " +
         "Kiểm tra hoặc xóa nội dung cũ trước khi chạy."
       );
     }

     editor.focus();

     const result = document.execCommand(
       "insertText",
       false,
       message
     );

     if (
       !result ||
       !editor.textContent.includes(message.slice(0, 25))
     ) {
       throw new Error("Không nhập được nội dung vào ChatGPT.");
     }
   }

   async function waitForSendButton(timeout = 10000) {
     const started = Date.now();

     while (Date.now() - started < timeout) {
       const button = findSendButton();

       if (button) return button;

       await sleep(300);
     }

     return null;
   }

   async function waitForComposerClear(timeout = 12000) {
     const started = Date.now();

     while (Date.now() - started < timeout) {
       const editor = findEditor();

       if (editor && !editor.textContent.trim()) {
         return true;
       }

       await sleep(300);
     }

     return false;
   }

   // ============================
   // SEND ONE PRODUCT
   // ============================

   sendBtn.addEventListener("click", async () => {
     const item = state.items[state.index];

     if (!item || state.busy || state.sent || state.prepared) {
       return;
     }

     state.busy = true;
     render();

     try {
       const editor = findEditor();

       if (!editor) {
         throw new Error(
           "Hãy mở đúng cuộc trò chuyện ChatGPT trước."
         );
       }

       // Không thêm ảnh nếu ô đang có prompt cũ.
       if (editor.textContent.trim()) {
         throw new Error(
           "Ô ChatGPT còn nội dung. " +
           "Hãy kiểm tra và xóa trước khi gửi máy mới."
         );
       }

       await attachImage(item);
       await enterText(buildPrompt(item));

       state.prepared = true;
       render();

       const button = await waitForSendButton();

       if (!button) {
         throw new Error(
           "Đã chuẩn bị ảnh và prompt nhưng chưa tìm thấy nút Send. " +
           "Bạn có thể tự bấm Send, sau đó chọn Đã gửi thủ công."
         );
       }

       // Nút Send theo HTML ChatGPT mới
       button.click();

       const sent = await waitForComposerClear();

       if (!sent) {
         throw new Error(
           "Đã bấm Send nhưng chưa xác nhận ô nhập được xóa. " +
           "Kiểm tra xem tin nhắn đã gửi chưa. " +
           "Nếu đã gửi, bấm Đã gửi thủ công."
         );
       }

       state.sent = true;
       state.prepared = false;

       log(
         `Đã gửi máy ${item.stt}. ` +
         "Chờ ChatGPT tạo ảnh, sau đó tải ảnh về."
       );

     } catch (error) {
       log(`Máy ${item.stt}: ${error.message}`);
       alert("SoundHub Auto Image:\n\n" + error.message);
     } finally {
       state.busy = false;
       render();
     }
   });

   // Xác nhận khi người dùng phải bấm Send bằng tay
   manualBtn.addEventListener("click", () => {
     if (!state.prepared || state.busy || state.sent) return;

     const confirmed = confirm(
       "Bạn đã kiểm tra và chắc chắn tin nhắn " +
       "của máy hiện tại đã được gửi vào ChatGPT?"
     );

     if (!confirmed) return;

     state.sent = true;
     state.prepared = false;

     log(`Đã xác nhận gửi thủ công máy ${state.items[state.index].stt}.`);
     render();
   });

   // Người dùng chỉ bấm nút này sau khi lưu ảnh
   nextBtn.addEventListener("click", () => {
     if (!state.sent || state.busy) return;

     const item = state.items[state.index];

     const confirmed = confirm(
       `Bạn đã tải và lưu ảnh infographic máy ${item.stt} chưa?`
     );

     if (!confirmed) return;

     log(`Hoàn tất máy ${item.stt}.`);

     state.index += 1;
     state.sent = false;
     state.prepared = false;

     render();
   });

   prevBtn.addEventListener("click", () => {
     if (state.busy || state.index === 0) return;

     const confirmed = confirm(
       "Quay lại máy trước? Hãy kiểm tra để tránh gửi trùng."
     );

     if (!confirmed) return;

     state.index -= 1;
     state.sent = false;
     state.prepared = false;

     render();
   });

   log("SoundHub Auto Image v1.1 đã khởi động.");

 })();
