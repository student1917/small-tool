
 // ==UserScript==
// @name         SoundHub - Auto TEXT-GPT
// @namespace    https://soundhub.vn/
// @version      1.0.0
// @description  Auto send Excel column A to ChatGPT
// @match        https://chatgpt.com/*
// @require      https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const PANEL_ID = 'sh-auto-text-gpt';

    const CONFIG = {
        pollInterval: 500,
        responseTimeout: 600000,
        startTimeout: 60000,
        stableTime: 3000,
        nextDelay: 1500
    };

    const state = {
        rows: [],
        running: false,
        paused: false,
        stopped: false,
        currentRow: 0,
        completed: 0,
        total: 0,
        thread: null,
        fileName: '',
        workbook: null
    };

    const sleep = ms =>
        new Promise(resolve => setTimeout(resolve, ms));

    const $ = id => document.getElementById(id);

    // ========================================
    // CHATGPT SELECTORS
    // ========================================

    function getComposer() {
        const selectors = [
            '#prompt-textarea',
            '[data-testid="prompt-textarea"]',
            'div.ProseMirror[contenteditable="true"]',
            'div.tiptap[contenteditable="true"]',
            'div[contenteditable="true"][role="textbox"]',
            'form div[contenteditable="true"]',
            'main div[contenteditable="true"]',
            'textarea[name="prompt"]',
            'textarea[placeholder]'
        ];
    
        for (const selector of selectors) {
            const elements = document.querySelectorAll(selector);
    
            for (const el of elements) {
                if (el.closest('#sh-auto-text-gpt')) continue;
                if (el.getClientRects().length === 0) continue;
                if (el.disabled || el.readOnly) continue;
    
                return el;
            }
        }
    
        return null;
    }

    function getSendButton() {
        return document.querySelector(
            'button[data-testid="send-button"]'
        ) || document.querySelector(
            'button[aria-label="Send prompt"]'
        ) || document.querySelector(
            'button[aria-label="Gửi lời nhắc"]'
        );
    }

    function getStopButton() {
        return document.querySelector(
            'button[data-testid="stop-button"]'
        ) || document.querySelector(
            'button[aria-label="Stop generating"]'
        ) || document.querySelector(
            'button[aria-label="Dừng tạo"]'
        );
    }

    function isGenerating() {
        return Boolean(getStopButton());
    }

    function getAssistantMessages() {
        return Array.from(
            document.querySelectorAll(
                '[data-message-author-role="assistant"]'
            )
        );
    }

    function getUserMessages() {
        return Array.from(
            document.querySelectorAll(
                '[data-message-author-role="user"]'
            )
        );
    }

    function getLastAssistant() {
        const messages = getAssistantMessages();

        return messages.length
            ? messages[messages.length - 1]
            : null;
    }

    function getThread() {
        return location.pathname;
    }

    function getComposerText() {
        const el = getComposer();

        if (!el) return '';

        return (
            el.value ??
            el.innerText ??
            el.textContent ??
            ''
        ).trim();
    }

    // ========================================
    // STATUS & LOG
    // ========================================

    function setStatus(text) {
        $('sh-text-status').textContent = text;
    }

    function log(text) {
        const box = $('sh-text-log');

        const time = new Date().toLocaleTimeString(
            'vi-VN'
        );

        const line = document.createElement('div');

        line.textContent = `[${time}] ${text}`;

        box.appendChild(line);
        box.scrollTop = box.scrollHeight;
    }

    function updateProgress() {
        const percent = state.total
            ? Math.round(
                state.completed / state.total * 100
            )
            : 0;

        $('sh-text-progress').style.width =
            percent + '%';

        $('sh-text-counter').textContent =
            `${state.completed}/${state.total} - ${percent}%`;

        $('sh-text-current').textContent =
            state.currentRow
                ? `Excel Row: ${state.currentRow}`
                : 'Excel Row: --';
    }

    function updateButtons() {
        $('sh-text-start').disabled = state.running;

        $('sh-text-pause').disabled =
            !state.running || state.paused;

        $('sh-text-resume').disabled =
            !state.running || !state.paused;

        $('sh-text-stop').disabled = !state.running;

        $('sh-text-file').disabled = state.running;

        $('sh-text-row').disabled = state.running;

        $('sh-text-sheet').disabled = state.running;
    }

    // ========================================
    // EXCEL READER
    // ONLY COLUMN A
    // ========================================

    function readSheet() {
        if (!state.workbook) return;

        const sheetName = $('sh-text-sheet').value;

        const sheet =
            state.workbook.Sheets[sheetName];

        state.rows = [];

        if (!sheet || !sheet['!ref']) {
            setStatus('Sheet không có dữ liệu.');
            return;
        }

        const range = XLSX.utils.decode_range(
            sheet['!ref']
        );

        for (let r = range.s.r; r <= range.e.r; r++) {

            const address = XLSX.utils.encode_cell({
                r: r,
                c: 0
            });

            const cell = sheet[address];

            if (!cell) continue;

            const text = String(
                cell.v ?? ''
            );

            if (!text.trim()) continue;

            state.rows.push({
                row: r + 1,
                text: text
            });
        }

        state.completed = 0;
        state.currentRow = 0;

        refreshTotal();

        log(
            `Sheet "${sheetName}": ` +
            `${state.rows.length} input hợp lệ.`
        );

        setStatus('Sẵn sàng.');
    }

    async function loadFile(file) {
        if (!file || state.running) return;

        try {
            const buffer = await file.arrayBuffer();

            state.workbook = XLSX.read(buffer, {
                type: 'array'
            });

            state.fileName = file.name;

            $('sh-text-filename').textContent =
                file.name;

            const select = $('sh-text-sheet');

            select.innerHTML = '';

            for (
                const name of state.workbook.SheetNames
            ) {
                const option =
                    document.createElement('option');

                option.value = name;
                option.textContent = name;

                select.appendChild(option);
            }

            readSheet();

        } catch (error) {
            state.rows = [];
            state.workbook = null;

            setStatus('Không đọc được Excel.');

            log(error.message);
        }
    }

    function getStartRow() {
        return Math.max(
            1,
            Math.floor(
                Number($('sh-text-row').value) || 1
            )
        );
    }

    function getQueue() {
        const startRow = getStartRow();

        return state.rows.filter(
            item => item.row >= startRow
        );
    }

    function refreshTotal() {
        state.total = getQueue().length;
        updateProgress();
    }

    // ========================================
    // SAFETY CONTROL
    // ========================================

    function checkState() {
        if (state.stopped) {
            throw new Error('USER_STOPPED');
        }

        if (getThread() !== state.thread) {
            throw new Error(
                'Thread đã thay đổi. Tool đã dừng.'
            );
        }
    }

    async function waitIfPaused() {
        while (state.paused) {
            checkState();
            await sleep(300);
        }

        checkState();
    }

    async function waitUntilIdle() {
        const start = Date.now();

        while (isGenerating()) {
            checkState();

            if (
                Date.now() - start >
                CONFIG.responseTimeout
            ) {
                throw new Error(
                    'ChatGPT chưa hoàn thành câu trả lời.'
                );
            }

            await sleep(CONFIG.pollInterval);
        }

        await waitIfPaused();
    }

    // ========================================
    // INSERT TEXT
    // NO EXTRA PROMPT
    // ========================================

    async function insertText(text) {
        checkState();

        const composer = getComposer();

        if (!composer) {
            throw new Error(
                'Không tìm thấy ô nhập ChatGPT.'
            );
        }

        if (getComposerText()) {
            throw new Error(
                'Ô nhập đang có nội dung. ' +
                'Hãy kiểm tra trước khi chạy tiếp.'
            );
        }

        composer.focus();

        if (
            composer.tagName === 'TEXTAREA' ||
            composer.tagName === 'INPUT'
        ) {
            const prototype =
                Object.getPrototypeOf(composer);

            const setter =
                Object.getOwnPropertyDescriptor(
                    prototype,
                    'value'
                )?.set;

            if (setter) {
                setter.call(composer, text);
            } else {
                composer.value = text;
            }

            composer.dispatchEvent(
                new Event('input', {
                    bubbles: true
                })
            );

        } else {
            const clipboard = new DataTransfer();

            clipboard.setData(
                'text/plain',
                text
            );

            composer.dispatchEvent(
                new ClipboardEvent('paste', {
                    clipboardData: clipboard,
                    bubbles: true,
                    cancelable: true
                })
            );

            await sleep(500);

            if (!getComposerText()) {
                composer.focus();

                document.execCommand(
                    'insertText',
                    false,
                    text
                );
            }
        }

        await sleep(500);

        const actual = getComposerText()
            .replace(/\s+/g, ' ');

        const expected = text.trim()
            .replace(/\s+/g, ' ');

        if (actual !== expected) {
            throw new Error(
                'Nội dung trong ô nhập không khớp Excel. ' +
                'Tool dừng để tránh gửi sai.'
            );
        }
    }

    // ========================================
    // SEND MESSAGE
    // ========================================

    async function sendMessage() {
        const start = Date.now();

        while (true) {
            await waitIfPaused();

            const button = getSendButton();

            if (
                button &&
                !button.disabled &&
                button.getAttribute(
                    'aria-disabled'
                ) !== 'true'
            ) {
                button.click();
                return;
            }

            if (Date.now() - start > 15000) {
                throw new Error(
                    'Không tìm thấy nút Send khả dụng.'
                );
            }

            await sleep(300);
        }
    }

    // ========================================
    // WAIT FOR NEW RESPONSE
    // ========================================

    async function waitForResponse(snapshot) {
        const startedAt = Date.now();

        let responseStarted = false;
        let userConfirmed = false;
        let stableSince = 0;
        let lastText = '';

        while (true) {
            checkState();

            const users = getUserMessages();

            const assistants =
                getAssistantMessages();

            const last = getLastAssistant();

            const generating = isGenerating();

            if (
                users.length > snapshot.userCount ||
                (
                    users.length &&
                    users[users.length - 1] !==
                        snapshot.lastUser
                )
            ) {
                userConfirmed = true;
            }

            const newAssistant = Boolean(
                last &&
                (
                    assistants.length >
                        snapshot.assistantCount ||
                    last !== snapshot.lastAssistant
                )
            );

            if (
                userConfirmed &&
                (generating || newAssistant)
            ) {
                responseStarted = true;
            }

            const elapsed =
                Date.now() - startedAt;

            if (
                !responseStarted &&
                elapsed > CONFIG.startTimeout
            ) {
                throw new Error(
                    'Không xác nhận được GPT đã nhận input. ' +
                    'Không tự gửi lại để tránh trùng.'
                );
            }

            if (elapsed > CONFIG.responseTimeout) {
                throw new Error(
                    'GPT phản hồi quá thời gian cho phép.'
                );
            }

            if (responseStarted) {
                const text = last
                    ? last.innerText.trim()
                    : '';

                if (
                    !generating &&
                    newAssistant &&
                    text
                ) {
                    if (text !== lastText) {
                        lastText = text;
                        stableSince = Date.now();
                    }

                    if (!stableSince) {
                        stableSince = Date.now();
                    }

                    if (
                        Date.now() - stableSince >=
                        CONFIG.stableTime
                    ) {
                        return text;
                    }

                } else {
                    stableSince = 0;
                    lastText = text;
                }
            }

            await sleep(CONFIG.pollInterval);
        }
    }

    // ========================================
    // MAIN AUTOMATION
    // ========================================

    async function startAutomation() {
        if (state.running) return;

        const queue = getQueue();

        if (!queue.length) {
            setStatus('Không có input để chạy.');
            return;
        }

        if (!/^\/c\/[^/]+/.test(getThread())) {
            setStatus(
                'Hãy mở thread ChatGPT đã thiết lập sẵn.'
            );
            return;
        }

        state.running = true;
        state.paused = false;
        state.stopped = false;
        state.completed = 0;
        state.total = queue.length;
        state.thread = getThread();

        updateButtons();
        updateProgress();

        log(
            `START - từ Excel Row ${getStartRow()}`
        );

        try {
            for (const item of queue) {
                await waitIfPaused();
                await waitUntilIdle();

                state.currentRow = item.row;

                updateProgress();

                setStatus(
                    `Đang nhập Row ${item.row}...`
                );

                log(`Row ${item.row}: Đang nhập.`);

                const users = getUserMessages();

                const snapshot = {
                    userCount: users.length,

                    lastUser: users.length
                        ? users[users.length - 1]
                        : null,

                    assistantCount:
                        getAssistantMessages().length,

                    lastAssistant:
                        getLastAssistant()
                };

                await insertText(item.text);

                await waitIfPaused();

                await sendMessage();

                log(`Row ${item.row}: Đã nhấn Send.`);

                setStatus(
                    `Row ${item.row}: Chờ GPT trả lời...`
                );

                await waitForResponse(snapshot);

                state.completed++;

                $('sh-text-row').value =
                    item.row + 1;

                updateProgress();

                log(
                    `Row ${item.row}: Hoàn thành.`
                );

                await sleep(CONFIG.nextDelay);

                await waitIfPaused();
            }

            setStatus('HOÀN THÀNH TẤT CẢ.');

            log('Đã chạy hết danh sách.');

        } catch (error) {
            if (error.message === 'USER_STOPPED') {
                setStatus('Đã dừng.');

                log('STOP theo yêu cầu.');

            } else {
                setStatus('Đã dừng do lỗi.');

                log(`LỖI: ${error.message}`);

                log(
                    `Kiểm tra Row ${state.currentRow} ` +
                    'trước khi chạy lại.'
                );
            }

        } finally {
            state.running = false;
            state.paused = false;

            updateButtons();
        }
    }

    function pauseAutomation() {
        if (!state.running) return;

        state.paused = true;

        setStatus(
            'PAUSE - Không gửi input tiếp theo.'
        );

        log('Đã tạm dừng.');

        updateButtons();
    }

    function resumeAutomation() {
        if (!state.running) return;

        state.paused = false;

        setStatus('Đang tiếp tục...');

        log('RESUME.');

        updateButtons();
    }

    function stopAutomation() {
        state.stopped = true;
        state.paused = false;

        setStatus('Đang dừng...');
    }

    // ========================================
    // UI STYLES
    // ========================================

    function injectStyles() {
        const style = document.createElement('style');

        style.textContent = `
            #${PANEL_ID} {
                position: fixed;
                top: 100px;
                right: 20px;
                width: 330px;
                max-height: 85vh;
                overflow-y: auto;
                background: #111827;
                color: #fff;
                border: 1px solid #334155;
                border-radius: 12px;
                box-shadow: 0 12px 40px #0005;
                z-index: 2147483647;
                font-family: Arial, sans-serif;
                font-size: 13px;
            }

            #${PANEL_ID} * {
                box-sizing: border-box;
            }

            #sh-text-header {
                background: #007bff;
                padding: 14px;
                border-radius: 11px 11px 0 0;
                display: flex;
                justify-content: space-between;
                align-items: center;
                cursor: move;
                font-weight: bold;
            }

            #sh-text-body {
                padding: 14px;
            }

            #${PANEL_ID} label {
                display: block;
                color: #cbd5e1;
                margin: 10px 0 5px;
            }

            #${PANEL_ID} input,
            #${PANEL_ID} select {
                width: 100%;
                background: #1e293b;
                color: #fff;
                border: 1px solid #475569;
                border-radius: 6px;
                padding: 9px;
            }

            #${PANEL_ID} button {
                cursor: pointer;
                color: white;
                border: none;
                border-radius: 6px;
                padding: 10px;
                font-weight: bold;
            }

            #${PANEL_ID} button:disabled {
                opacity: .35;
                cursor: not-allowed;
            }

            #sh-text-actions {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 7px;
                margin: 14px 0;
            }

            #sh-text-start {
                background: #007bff;
            }

            #sh-text-pause {
                background: #b7791f;
            }

            #sh-text-resume {
                background: #16a34a;
            }

            #sh-text-stop {
                background: #dc2626;
            }

            #sh-text-minimize {
                background: transparent;
                padding: 2px 8px !important;
            }

            #sh-text-filename {
                color: #94a3b8;
                margin-top: 6px;
                font-size: 11px;
                overflow-wrap: anywhere;
            }

            #sh-text-status {
                background: #1e293b;
                border-radius: 6px;
                padding: 10px;
                color: #38bdf8;
                line-height: 1.5;
                margin-bottom: 10px;
            }

            #sh-text-progress-track {
                background: #334155;
                height: 7px;
                border-radius: 20px;
                overflow: hidden;
                margin: 8px 0;
            }

            #sh-text-progress {
                background: #00bfff;
                height: 100%;
                width: 0%;
                transition: width .3s;
            }

            #sh-text-counter {
                text-align: center;
                color: #cbd5e1;
            }

            #sh-text-current {
                margin: 8px 0;
                color: #94a3b8;
            }

            #sh-text-log {
                height: 140px;
                overflow-y: auto;
                background: #020617;
                padding: 8px;
                border-radius: 6px;
                font-size: 11px;
                line-height: 1.7;
                color: #94a3b8;
                overflow-wrap: anywhere;
            }

            .sh-text-note {
                font-size: 11px;
                color: #94a3b8;
                line-height: 1.6;
                margin-top: 8px;
            }
        `;

        document.head.appendChild(style);
    }

    // ========================================
    // DRAGGABLE PANEL
    // ========================================

    function enableDrag(panel) {
        const header = $('sh-text-header');

        let dragging = false;
        let offsetX = 0;
        let offsetY = 0;

        header.addEventListener('mousedown', e => {
            if (e.target.closest('button')) return;

            dragging = true;

            const rect =
                panel.getBoundingClientRect();

            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;

            e.preventDefault();
        });

        document.addEventListener('mousemove', e => {
            if (!dragging) return;

            panel.style.left = Math.max(
                0,
                Math.min(
                    window.innerWidth - panel.offsetWidth,
                    e.clientX - offsetX
                )
            ) + 'px';

            panel.style.top = Math.max(
                0,
                Math.min(
                    window.innerHeight - 45,
                    e.clientY - offsetY
                )
            ) + 'px';

            panel.style.right = 'auto';
        });

        document.addEventListener('mouseup', () => {
            dragging = false;
        });
    }

    // ========================================
    // CREATE PANEL
    // ========================================

    function createPanel() {
        if ($(PANEL_ID)) return;

        const panel = document.createElement('div');

        panel.id = PANEL_ID;

        panel.innerHTML = `
            <div id="sh-text-header">
                <span>SoundHub Auto TEXT-GPT v1.0</span>
                <button id="sh-text-minimize">−</button>
            </div>

            <div id="sh-text-body">

                <label>File Excel</label>

                <input
                    type="file"
                    id="sh-text-file"
                    accept=".xlsx,.xls,.csv"
                >

                <div id="sh-text-filename">
                    Chưa chọn file
                </div>

                <label>Chọn Sheet</label>

                <select id="sh-text-sheet">
                    <option>--</option>
                </select>

                <label>Start Row</label>

                <input
                    id="sh-text-row"
                    type="number"
                    min="1"
                    step="1"
                    value="1"
                >

                <div class="sh-text-note">
                    Input Column: A (cố định)<br>
                    Không prompt. Không upload ảnh.<br>
                    Bỏ qua tất cả các ô trống.
                </div>

                <div id="sh-text-actions">
                    <button id="sh-text-start">
                        START
                    </button>

                    <button id="sh-text-pause">
                        PAUSE
                    </button>

                    <button id="sh-text-resume">
                        RESUME
                    </button>

                    <button id="sh-text-stop">
                        STOP
                    </button>
                </div>

                <div id="sh-text-status">
                    Chờ chọn file Excel.
                </div>

                <div id="sh-text-progress-track">
                    <div id="sh-text-progress"></div>
                </div>

                <div id="sh-text-counter">
                    0/0 - 0%
                </div>

                <div id="sh-text-current">
                    Excel Row: --
                </div>

                <div id="sh-text-log"></div>

            </div>
        `;

        document.body.appendChild(panel);

        $('sh-text-file').addEventListener(
            'change',
            e => loadFile(e.target.files[0])
        );

        $('sh-text-sheet').addEventListener(
            'change',
            readSheet
        );

        $('sh-text-row').addEventListener(
            'input',
            refreshTotal
        );

        $('sh-text-start').addEventListener(
            'click',
            startAutomation
        );

        $('sh-text-pause').addEventListener(
            'click',
            pauseAutomation
        );

        $('sh-text-resume').addEventListener(
            'click',
            resumeAutomation
        );

        $('sh-text-stop').addEventListener(
            'click',
            stopAutomation
        );

        $('sh-text-minimize').addEventListener(
            'click',
            () => {
                const body = $('sh-text-body');

                const hidden =
                    body.style.display === 'none';

                body.style.display =
                    hidden ? 'block' : 'none';

                $('sh-text-minimize').textContent =
                    hidden ? '−' : '+';
            }
        );

        enableDrag(panel);

        updateButtons();
        updateProgress();
    }

    // ========================================
    // INIT
    // ========================================

    function init() {
        if (!document.body) {
            setTimeout(init, 500);
            return;
        }

        if ($(PANEL_ID)) return;

        injectStyles();
        createPanel();

        console.log(
            '[SoundHub] Auto TEXT-GPT v1.0 loaded.'
        );
    }

    init();

})();
