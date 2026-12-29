
// ==UserScript==
// @name         SoundHub Auto TEXT-GPT
// @namespace    https://soundhub.vn/
// @version      1.1.1
// @description  Auto send Excel column A to ChatGPT
// @match        https://chatgpt.com/*
// @match        https://chat.openai.com/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
    "use strict";

    if (window.__soundhubAutoText) return;
    window.__soundhubAutoText = true;

    const $ = (s, root = document) =>
        root.querySelector(s);

    const wait = ms =>
        new Promise(r => setTimeout(r, ms));

    const state = {
        book: null,
        items: [],
        index: 0,
        running: false,
        paused: false,
        stopped: false,
        thread: "",
        completed: 0,
        total: 0
    };

    const CONFIG = {
        pollInterval: 500,
        editorTimeout: 15000,
        startTimeout: 120000,
        responseTimeout: 900000,
        stableTime: 5000,
        nextDelay: 2000
    };

    // ========================================
    // CHATGPT EDITOR
    // Based on SoundHub Auto Image
    // ========================================

    function findEditor() {
        return (
            $("#prompt-textarea[contenteditable='true']") ||
            $(".ProseMirror[contenteditable='true']") ||
            $("[contenteditable='true'][data-placeholder]") ||
            $("#prompt-textarea")
        );
    }

    function findSendButton() {
    const selectors = [
        '#composer-submit-button',
        '[data-testid="send-button"]',
        'button[aria-label="Send prompt"]',
        'button[aria-label="Send message"]',
        'button[aria-label="Gửi tin nhắn"]',
        'button[aria-label="Gửi lời nhắc"]',
        'button[aria-label="Gửi"]'
    ];

    for (const selector of selectors) {
        const buttons = document.querySelectorAll(selector);

        for (const button of buttons) {
            if (!button.getClientRects().length) continue;
            if (button.disabled) continue;
            if (button.getAttribute("aria-disabled") === "true") continue;
            if (button.closest("#sht-panel")) continue;

            return button;
        }
    }

    return null;
}

    function findStopButton() {
        return (
            $("[data-testid='stop-button']") ||
            $("button[aria-label='Stop generating']") ||
            $("button[aria-label='Stop streaming']") ||
            $("button[aria-label='Dừng tạo']") ||
            $("button[aria-label='Dừng phản hồi']")
        );
    }

    function isGenerating() {
        return Boolean(findStopButton());
    }

    function assistantMessages() {
        return Array.from(
            document.querySelectorAll(
                '[data-message-author-role="assistant"]'
            )
        );
    }

    function userMessages() {
        return Array.from(
            document.querySelectorAll(
                '[data-message-author-role="user"]'
            )
        );
    }

    function messageKey(el) {
        return el?.getAttribute("data-message-id") ||
            el?.closest("[data-message-id]")
                ?.getAttribute("data-message-id") ||
            el;
    }

    function editorText(editor) {
        return String(
            editor?.value ??
            editor?.innerText ??
            editor?.textContent ??
            ""
        );
    }

    function normalizeText(text) {
        return String(text)
            .replace(/\r\n/g, "\n")
            .replace(/\s+/g, " ")
            .trim();
    }

    // ========================================
    // CONTROL
    // ========================================

    function checkState() {
        if (state.stopped) {
            throw new Error("USER_STOPPED");
        }

        if (location.pathname !== state.thread) {
            throw new Error(
                "Thread đã thay đổi. Tool đã dừng."
            );
        }
    }

    async function checkPause() {
        checkState();

        while (state.paused) {
            checkState();
            await wait(300);
        }

        checkState();
    }

    async function waitForEditor() {
        const started = Date.now();

        while (Date.now() - started < CONFIG.editorTimeout) {
            checkState();

            const editor = findEditor();

            if (editor) return editor;

            await wait(500);
        }

        throw new Error(
            "Không tìm thấy ô nhập ChatGPT."
        );
    }

    async function waitUntilIdle() {
        const started = Date.now();

        while (isGenerating()) {
            checkState();

            if (
                Date.now() - started >
                CONFIG.responseTimeout
            ) {
                throw new Error(
                    "GPT đang xử lý quá lâu."
                );
            }

            await wait(CONFIG.pollInterval);
        }

        await checkPause();
    }

    // ========================================
    // INSERT TEXT
    // Same mechanism as Auto Image
    // ========================================

    async function enterText(message) {
        const editor = await waitForEditor();

        await checkPause();

        if (editorText(editor).trim()) {
            throw new Error(
                "Ô ChatGPT đang có nội dung. " +
                "Hãy xóa hoặc gửi trước."
            );
        }

        editor.focus();

        document.execCommand(
            "insertText",
            false,
            message
        );

        await wait(500);

        if (
            normalizeText(editorText(editor)) !==
            normalizeText(message)
        ) {
            throw new Error(
                "Nội dung nhập không khớp Excel."
            );
        }
    }

    // ========================================
    // SEND MESSAGE
    // ========================================

    async function sendMessage() {
    await checkPause();

    const editor = await waitForEditor();

    if (!editorText(editor).trim()) {
        throw new Error("Ô nhập không có nội dung.");
    }

    const button = findSendButton();

    if (button && !button.disabled &&
        button.getAttribute("aria-disabled") !== "true") {
        button.click();
        return;
    }

    log("Không tìm thấy nút gửi. Thử gửi bằng Enter.");

    editor.focus();

    editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        keyCode: 13,
        which: 13,
        bubbles: true,
        cancelable: true
    }));
}

    // ========================================
    // WAIT FOR GPT RESPONSE
    // ========================================

    function takeSnapshot() {
        const users = userMessages();
        const assistants = assistantMessages();

        return {
            userCount: users.length,
            assistantCount: assistants.length,
            lastUser: messageKey(users.at(-1)),
            lastAssistant: messageKey(assistants.at(-1))
        };
    }

    async function waitForResponse(snapshot, input) {
        const started = Date.now();

        let confirmed = false;
        let responseStarted = false;
        let stableSince = 0;
        let lastText = "";

        while (true) {
            checkState();

            const users = userMessages();
            const assistants = assistantMessages();

            const lastUser = users.at(-1);
            const lastAssistant = assistants.at(-1);

            const generating = isGenerating();

            const newUser = lastUser && (
                users.length > snapshot.userCount ||
                messageKey(lastUser) !== snapshot.lastUser
            );

            if (
                newUser &&
                normalizeText(lastUser.innerText)
                    .includes(normalizeText(input))
            ) {
                confirmed = true;
            }

            const newAssistant = lastAssistant && (
                assistants.length > snapshot.assistantCount ||
                messageKey(lastAssistant) !== snapshot.lastAssistant
            );

            if (
                confirmed &&
                (generating || newAssistant)
            ) {
                responseStarted = true;
            }

            const elapsed = Date.now() - started;

            if (
                !responseStarted &&
                elapsed > CONFIG.startTimeout
            ) {
                throw new Error(
                    "Không xác nhận được GPT đã nhận input. " +
                    "Không tự gửi lại để tránh trùng."
                );
            }

            if (elapsed > CONFIG.responseTimeout) {
                throw new Error(
                    "GPT phản hồi quá thời gian cho phép."
                );
            }

            if (
                responseStarted &&
                newAssistant &&
                !generating
            ) {
                const text = String(
                    lastAssistant.innerText || ""
                ).trim();

                if (text && text !== lastText) {
                    lastText = text;
                    stableSince = Date.now();
                }

                const sendButton = findSendButton();

                const idle = Boolean(
                    findEditor() &&
                    sendButton &&
                    !findStopButton()
                );

                if (!idle || !text) {
                    stableSince = 0;
                } else {
                    if (!stableSince) {
                        stableSince = Date.now();
                    }

                    if (
                        Date.now() - stableSince >=
                        CONFIG.stableTime
                    ) {
                        return;
                    }
                }

            } else {
                stableSince = 0;
                lastText = "";
            }

            await wait(CONFIG.pollInterval);
        }
    }

    // ========================================
    // UI
    // ========================================

    const style = document.createElement("style");

    style.textContent = `
        #sht-panel {
            position: fixed;
            left: 18px;
            bottom: 18px;
            z-index: 2147483647;
            width: 340px;
            max-height: 85vh;
            overflow-y: auto;
            background: #fff;
            color: #162638;
            padding: 16px;
            border: 1px solid #bcd1ec;
            border-radius: 14px;
            box-shadow: 0 8px 35px #0003;
            font: 13px/1.5 Arial,sans-serif;
        }

        #sht-panel * {
            box-sizing: border-box;
        }

        #sht-panel h3 {
            margin: 0 0 12px;
            color: #007bff;
            font-size: 17px;
        }

        #sht-panel label {
            display: block;
            font-weight: bold;
            margin: 10px 0 5px;
        }

        #sht-panel input,
        #sht-panel select {
            width: 100%;
            padding: 8px;
            background: white;
            color: #162638;
            border: 1px solid #bdd0e4;
            border-radius: 7px;
        }

        #sht-actions {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 7px;
            margin-top: 12px;
        }

        #sht-panel button {
            padding: 10px;
            color: white;
            border: 0;
            border-radius: 7px;
            cursor: pointer;
            font-weight: bold;
            background: #007bff;
        }

        #sht-panel button:disabled {
            opacity: .4;
            cursor: not-allowed;
        }

        #sht-pause {
            background: #d97706 !important;
        }

        #sht-resume {
            background: #14936c !important;
        }

        #sht-stop {
            background: #dc2626 !important;
        }

        #sht-status {
            background: #eff6ff;
            padding: 10px;
            margin-top: 12px;
            border-radius: 8px;
            color: #005ab8;
            white-space: pre-wrap;
        }

        #sht-preview {
            background: #f3f6fa;
            padding: 10px;
            border-radius: 8px;
            max-height: 140px;
            overflow: auto;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            margin-top: 10px;
        }

        #sht-log {
            font-size: 11px;
            color: #586779;
            max-height: 130px;
            overflow-y: auto;
            white-space: pre-wrap;
            margin-top: 10px;
        }

        #sht-track {
            height: 7px;
            background: #dce6f1;
            border-radius: 10px;
            overflow: hidden;
            margin-top: 10px;
        }

        #sht-progress {
            height: 100%;
            width: 0%;
            background: #007bff;
        }

        #sht-counter {
            text-align: center;
            margin-top: 5px;
        }

        #sht-close {
            position: absolute;
            top: 4px;
            right: 6px;
            background: transparent !important;
            color: #667 !important;
        }

        #sht-launcher {
            position: fixed;
            left: 18px;
            bottom: 18px;
            z-index: 2147483647;
            background: #007bff;
            color: white;
            border: 0;
            border-radius: 10px;
            padding: 12px 16px;
            cursor: pointer;
            display: none;
        }

        #sht-note {
            color: #64748b;
            font-size: 11px;
            margin-top: 8px;
        }
    `;

    document.head.appendChild(style);

    const panel = document.createElement("div");

    panel.id = "sht-panel";

    panel.innerHTML = `
        <button id="sht-close">×</button>

        <h3>SoundHub Auto TEXT v1.1</h3>

        <label>1. Chọn file Excel</label>
        <input
            id="sht-file"
            type="file"
            accept=".xlsx,.xls,.csv"
        >

        <label>2. Chọn Sheet</label>
        <select id="sht-sheet">
            <option value="">Chọn Excel trước</option>
        </select>

        <label>3. Start Row</label>
        <input
            id="sht-row"
            type="number"
            min="1"
            step="1"
            value="1"
        >

        <div id="sht-note">
            Input Column: A (cố định)<br>
            Không prompt. Không upload ảnh.<br>
            Giữ nguyên giá và bảo hành.<br>
            Bỏ qua ô trống.
        </div>

        <div id="sht-actions">
            <button id="sht-start">START</button>
            <button id="sht-pause">PAUSE</button>
            <button id="sht-resume">RESUME</button>
            <button id="sht-stop">STOP</button>
        </div>

        <div id="sht-status">
            Chờ chọn Excel.
        </div>

        <div id="sht-track">
            <div id="sht-progress"></div>
        </div>

        <div id="sht-counter">0/0 - 0%</div>

        <div id="sht-preview">
            Chưa có input.
        </div>

        <div id="sht-log"></div>
    `;

    document.body.appendChild(panel);

    const launcher = document.createElement("button");

    launcher.id = "sht-launcher";
    launcher.textContent = "SoundHub TEXT";

    document.body.appendChild(launcher);

    $("#sht-close").onclick = () => {
        panel.style.display = "none";
        launcher.style.display = "block";
    };

    launcher.onclick = () => {
        panel.style.display = "block";
        launcher.style.display = "none";
    };

    const fileInput = $("#sht-file");
    const sheetInput = $("#sht-sheet");
    const rowInput = $("#sht-row");

    const startBtn = $("#sht-start");
    const pauseBtn = $("#sht-pause");
    const resumeBtn = $("#sht-resume");
    const stopBtn = $("#sht-stop");

    const statusBox = $("#sht-status");
    const previewBox = $("#sht-preview");
    const logBox = $("#sht-log");

    function status(message) {
        statusBox.textContent = message;
    }

    function log(message) {
        const time = new Date()
            .toLocaleTimeString("vi-VN");

        logBox.textContent =
            `[${time}] ${message}\n` +
            logBox.textContent;
    }

    function startRow() {
        return Math.max(
            1,
            Math.floor(Number(rowInput.value) || 1)
        );
    }

    function getQueue() {
        return state.items.filter(
            item => item.row >= startRow()
        );
    }

    function renderButtons() {
        startBtn.disabled =
            state.running || !getQueue().length;

        pauseBtn.disabled =
            !state.running || state.paused;

        resumeBtn.disabled =
            !state.running || !state.paused;

        stopBtn.disabled = !state.running;

        fileInput.disabled = state.running;
        sheetInput.disabled = state.running;
        rowInput.disabled = state.running;
    }

    function renderProgress() {
        const percent = state.total
            ? Math.round(
                state.completed / state.total * 100
            )
            : 0;

        $("#sht-progress").style.width =
            percent + "%";

        $("#sht-counter").textContent =
            `${state.completed}/${state.total} - ${percent}%`;
    }

    function renderPreview() {
        const queue = getQueue();
        const item = queue[0];

        state.total = queue.length;
        state.completed = 0;

        previewBox.textContent = item
            ? `Excel Row: ${item.row}\n\n${item.text}`
            : "Không còn input.";

        renderProgress();
        renderButtons();
    }

    // ========================================
    // EXCEL
    // ONLY COLUMN A
    // ========================================

    function loadSheet() {
        if (state.running || !state.book) return;

        const name = sheetInput.value;

        const sheet = state.book.Sheets[name];

        state.items = [];

        if (!sheet || !sheet["!ref"]) {
            renderPreview();
            status("Sheet không có dữ liệu.");
            return;
        }

        const range = XLSX.utils.decode_range(
            sheet["!ref"]
        );

        for (
            let r = range.s.r;
            r <= range.e.r;
            r++
        ) {
            const address = XLSX.utils.encode_cell({
                r,
                c: 0
            });

            const cell = sheet[address];

            if (!cell) continue;

            const text = String(cell.v ?? "");

            if (!text.trim()) continue;

            state.items.push({
                row: r + 1,
                text
            });
        }

        state.index = 0;

        log(
            `Sheet "${name}": ` +
            `${state.items.length} input hợp lệ.`
        );

        status("Sẵn sàng.");

        renderPreview();
    }

    fileInput.onchange = async () => {
        if (state.running) return;

        const file = fileInput.files[0];

        if (!file) return;

        state.items = [];
        state.book = null;
        renderPreview();

        try {
            status("Đang đọc Excel...");

            const data = await file.arrayBuffer();

            state.book = XLSX.read(data, {
                type: "array"
            });

            sheetInput.replaceChildren();

            for (const name of state.book.SheetNames) {
                sheetInput.add(
                    new Option(name, name)
                );
            }

            loadSheet();

        } catch (error) {
            status("Không đọc được Excel.");
            log(error.message);
        }
    };

    sheetInput.onchange = loadSheet;

    rowInput.oninput = () => {
        if (!state.running) {
            renderPreview();
        }
    };

    // ========================================
    // MAIN AUTO LOOP
    // ========================================

    async function run() {
        if (state.running) return;

        const queue = getQueue();

        if (!queue.length) {
            status("Không có input.");
            return;
        }

        if (!/\/c\/[^/]+/.test(location.pathname)) {
            status("Hãy mở thread ChatGPT có sẵn.");
            return;
        }

        state.running = true;
        state.paused = false;
        state.stopped = false;
        state.thread = location.pathname;

        state.completed = 0;
        state.total = queue.length;

        renderButtons();
        renderProgress();

        log(`START - từ Excel Row ${startRow()}`);

        let currentRow = startRow();

        try {
            for (const item of queue) {
                currentRow = item.row;

                await checkPause();
                await waitUntilIdle();

                previewBox.textContent =
                    `Excel Row: ${item.row}\n\n${item.text}`;

                status(`Row ${item.row}: Đang nhập...`);

                log(`Row ${item.row}: Đang nhập.`);

                const snapshot = takeSnapshot();

                // SEND ORIGINAL INPUT ONLY
                await enterText(item.text);

                await wait(900);

                await checkPause();

                await sendMessage();

                log(`Row ${item.row}: Đã nhấn Gửi.`);

                status(
                    `Row ${item.row}: Chờ GPT trả lời...`
                );

                await waitForResponse(
                    snapshot,
                    item.text
                );

                state.completed++;

                rowInput.value = item.row + 1;

                renderProgress();

                log(`Row ${item.row}: Hoàn thành.`);

                await wait(CONFIG.nextDelay);

                await checkPause();
            }

            status("HOÀN THÀNH TẤT CẢ.");

            log("Đã chạy hết danh sách.");

        } catch (error) {
            if (error.message === "USER_STOPPED") {
                status("Đã dừng.");
                log("STOP theo yêu cầu.");

            } else {
                status("Đã dừng do lỗi.");

                log(`LỖI: ${error.message}`);

                log(
                    `Kiểm tra Row ${currentRow} ` +
                    "trước khi chạy lại."
                );
            }

        } finally {
            state.running = false;
            state.paused = false;

            renderButtons();
        }
    }

    startBtn.onclick = run;

    pauseBtn.onclick = () => {
        if (!state.running) return;

        state.paused = true;

        status("PAUSE - Không gửi input tiếp theo.");

        log("Đã tạm dừng.");

        renderButtons();
    };

    resumeBtn.onclick = () => {
        if (!state.running) return;

        state.paused = false;

        status("Đang tiếp tục...");

        log("RESUME.");

        renderButtons();
    };

    stopBtn.onclick = () => {
        state.stopped = true;
        state.paused = false;

        status("Đang dừng...");
    };

    renderButtons();

    console.log(
        "[SoundHub] Auto TEXT-GPT v1.1.0 loaded."
    );

})();
