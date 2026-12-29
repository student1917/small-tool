// ==UserScript==
// @name         SoundHub - Auto Attributes & Variations
// @namespace    https://soundhub.vn/
// @version      2.5.0
// @description  Auto WooCommerce attributes, SelectWoo, variation prices, random regular price, keep scroll position.
// @match        https://soundhub.vn/wp-admin/*
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const PAGE =
        typeof unsafeWindow !== 'undefined'
            ? unsafeWindow
            : window;

    const $ =
        PAGE.jQuery ||
        window.jQuery;

    const UI_ID =
        'soundhub-auto-attr-ui-v250';

    const BTN_ID =
        'soundhub-auto-attr-btn-v250';

    const sleep = ms =>
        new Promise(resolve =>
            setTimeout(resolve, ms)
        );


    // =========================================================
    // SCROLL CONTROL
    // =========================================================

    let SH_SAVED_SCROLL_Y = 0;

    function saveScrollPosition() {

        SH_SAVED_SCROLL_Y =
            window.scrollY ||
            document.documentElement.scrollTop ||
            document.body.scrollTop ||
            0;
    }

    function restoreScrollPosition() {

        try {

            window.scrollTo({
                top: SH_SAVED_SCROLL_Y,
                left: 0,
                behavior: 'instant'
            });

        } catch (_) {

            window.scrollTo(
                0,
                SH_SAVED_SCROLL_Y
            );
        }
    }

    async function restoreScrollPositionDelayed() {

        restoreScrollPosition();

        await sleep(50);

        restoreScrollPosition();

        await sleep(120);

        restoreScrollPosition();
    }


    // =========================================================
    // BASIC UTILS
    // =========================================================

    function norm(value) {

        return String(value ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/đ/g, 'd')
            .replace(/Đ/g, 'D')
            .toLowerCase()
            .replace(/[“”‘’]/g, '"')
            .replace(/×/g, 'x')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function compact(value) {

        return norm(value)
            .replace(/\s+/g, '');
    }

    function esc(value) {

        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function money(value) {

        if (!Number.isFinite(value)) {
            return '';
        }

        return new Intl.NumberFormat(
            'vi-VN'
        ).format(value) + 'đ';
    }

    function fire(el) {

        if (!el) {
            return;
        }

        ['input', 'change'].forEach(
            type => {

                el.dispatchEvent(
                    new Event(
                        type,
                        {
                            bubbles: true
                        }
                    )
                );
            }
        );

        if ($) {
            $(el).trigger('change');
        }
    }

    function setValue(
        el,
        value
    ) {

        if (!el) {
            return false;
        }

        el.value =
            String(value ?? '');

        fire(el);

        return true;
    }


    // =========================================================
    // PRICE HELPERS
    // =========================================================

    function parseMoney(text) {

        let s =
            norm(text)
                .replace(/,/g, '.');

        let m =
            s.match(
                /(\d{1,3})\s*tr\s*(\d{1,3})\b/
            );

        if (m) {

            const whole =
                Number(m[1]);

            const tail =
                Number(m[2]) /
                Math.pow(
                    10,
                    m[2].length
                );

            return Math.round(
                (
                    whole +
                    tail
                ) *
                1000000
            );
        }

        m =
            s.match(
                /(\d+(?:\.\d+)?)\s*(?:tr|trieu|m)\b/
            );

        if (m) {

            return Math.round(
                Number(m[1]) *
                1000000
            );
        }

        m =
            s.match(
                /\b(\d[\d.]*)\s*(?:d|dong|vnd)?\b/
            );

        if (m) {

            const num =
                Number(
                    m[1]
                        .replace(/\./g, '')
                );

            if (
                num >= 100000
            ) {

                return Math.round(
                    num
                );
            }
        }

        return null;
    }


    // =========================================================
    // RANDOM REGULAR PRICE
    // 10 VALUES: 1.10 -> 1.19
    // =========================================================

    function randomMarkupFactor() {

        const values = [
            1.10,
            1.11,
            1.12,
            1.13,
            1.14,
            1.15,
            1.16,
            1.17,
            1.18,
            1.19
        ];

        return values[
            Math.floor(
                Math.random() *
                values.length
            )
        ];
    }

    function roundPrice100k(value) {

        return Math.round(
            value / 100000
        ) * 100000;
    }


    // =========================================================
    // DETECT PRICE
    // INPUT "giá" = SALE PRICE
    // REGULAR PRICE = SALE × RANDOM 1.10 -> 1.19
    // =========================================================

    function detectPrices(text) {

        const n =
            norm(text);

        let sale =
            null;

        const re =
            /\bgia\b/g;

        let match;

        while (
            (
                match =
                re.exec(n)
            )
        ) {

            const after =
                n.slice(
                    match.index,
                    match.index + 60
                );

            const candidate =
                parseMoney(
                    after.replace(
                        /^gia\s*[:\-]?\s*/,
                        ''
                    )
                );

            if (candidate) {

                sale =
                    candidate;

                break;
            }
        }

        if (!sale) {

            return {

                regular:
                    null,

                sale:
                    null,

                multiplier:
                    null
            };
        }

        const multiplier =
            randomMarkupFactor();

        const regular =
            roundPrice100k(
                sale *
                multiplier
            );

        return {

            regular,

            sale,

            multiplier
        };
    }


    // =========================================================
    // CPU
    // =========================================================

    function detectCpu(text) {

        const n =
            norm(text);

        let m =
            n.match(
                /\b(i[3579])[\s-]?(\d{4,5}[a-z]{0,3}\d{0,3})\b/i
            );

        if (m) {

            const family =
                m[1]
                    .toLowerCase();

            const sku =
                `${family}-${m[2].toUpperCase()}`;

            return {

                display:
                    sku,

                candidates: [

                    sku,

                    `${family} ${m[2].toUpperCase()}`,

                    `Intel Core ${family}`

                ]
            };
        }

        m =
            n.match(
                /\b(?:intel\s+)?(?:core\s+)?ultra\s*([579])(?:[\s-]+(\d{3}[a-z]{0,3}))?\b/i
            );

        if (m) {

            const level =
                m[1];

            const sku =
                m[2]
                    ? `Ultra ${level} ${m[2].toUpperCase()}`
                    : null;

            const candidates =
                [];

            if (sku) {

                candidates.push(
                    sku,
                    `Core ${sku}`,
                    `Intel Core ${sku}`
                );
            }

            candidates.push(
                `Intel Core Ultra ${level}`,
                `Ultra ${level}`
            );

            return {

                display:
                    sku ||
                    `Intel Core Ultra ${level}`,

                candidates
            };
        }

        m =
            n.match(
                /\b(x1[ep]-\d{2}-\d{3})\b/i
            );

        if (m) {

            const sku =
                m[1]
                    .toUpperCase();

            return {

                display:
                    `Qualcomm Snapdragon X Elite ${sku}`,

                candidates: [

                    `Qualcomm Snapdragon X Elite ${sku}`,

                    `Snapdragon X Elite ${sku}`,

                    'Qualcomm Snapdragon X Elite',

                    'Snapdragon X Elite'

                ]
            };
        }

        const patterns = [

            [
                /\bcore\s*i9\b|\bi9\b/,
                ['Intel Core i9']
            ],

            [
                /\bcore\s*i7\b|\bi7\b/,
                ['Intel Core i7']
            ],

            [
                /\bcore\s*i5\b|\bi5\b/,
                ['Intel Core i5']
            ],

            [
                /\bcore\s*i3\b|\bi3\b/,
                ['Intel Core i3']
            ],

            [
                /\bryzen\s*9\b/,
                [
                    'AMD Ryzen 9',
                    'Ryzen 9'
                ]
            ],

            [
                /\bryzen\s*7\b/,
                [
                    'Ryzen 7',
                    'AMD Ryzen 7'
                ]
            ],

            [
                /\bryzen\s*5\b/,
                [
                    'Ryzen 5',
                    'AMD Ryzen 5'
                ]
            ],

            [
                /\bryzen\s*3\b/,
                [
                    'Ryzen 3',
                    'AMD Ryzen 3'
                ]
            ],

            [
                /\bsnapdragon\s*x\s*elite\b/,
                [
                    'Qualcomm Snapdragon X Elite',
                    'Snapdragon X Elite'
                ]
            ],

            [
                /\bsnapdragon\s*x\s*plus\b/,
                [
                    'Qualcomm Snapdragon X Plus',
                    'Snapdragon X Plus'
                ]
            ],

            [
                /\bm5\b/,
                ['Apple M5']
            ],

            [
                /\bm4\b/,
                ['Apple M4']
            ],

            [
                /\bm3\b/,
                ['Apple M3']
            ],

            [
                /\bm2\b/,
                ['Apple M2']
            ],

            [
                /\bm1\b/,
                ['Apple M1']
            ]
        ];

        for (
            const [
                regex,
                candidates
            ]
            of patterns
        ) {

            if (
                regex.test(n)
            ) {

                return {

                    display:
                        candidates[0],

                    candidates
                };
            }
        }

        return null;
    }


    // =========================================================
    // RAM
    // =========================================================

    function detectRam(text) {

        const n =
            norm(text);

        let m =
            n.match(
                /\bram\s*[:\-]?\s*(\d{1,3})\s*(?:gb|g)\b/
            );

        if (!m) {

            m =
                n.match(
                    /\b(\d{1,3})\s*(?:gb|g)\s*ram\b/
                );
        }

        if (!m) {
            return null;
        }

        const amount =
            m[1];

        return {

            display:
                `${amount}GB`,

            candidates: [

                `${amount}GB`,

                `${amount} GB`

            ]
        };
    }


    // =========================================================
    // STORAGE
    // =========================================================

    function detectStorage(text) {

        const n =
            norm(text);

        const patterns = [

            {
                regex:
                    /\bssd\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(tb|gb|t|g)\b/,

                type:
                    'ssd'
            },

            {
                regex:
                    /\bhdd\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(tb|gb|t|g)\b/,

                type:
                    'hdd'
            }
        ];

        for (
            const item
            of patterns
        ) {

            const m =
                n.match(
                    item.regex
                );

            if (!m) {
                continue;
            }

            let unit =
                m[2]
                    .toLowerCase();

            if (
                unit === 't'
            ) {

                unit =
                    'tb';
            }

            if (
                unit === 'g'
            ) {

                unit =
                    'gb';
            }

            const size =
                Number(m[1]);

            const base =
                `${size}${unit.toUpperCase()}`;

            let candidates;

            if (
                item.type === 'ssd'
            ) {

                candidates = [

                    `SSD: ${base}`,

                    base

                ];

            } else {

                candidates = [

                    `HDD: ${base}`,

                    base

                ];
            }

            return {

                display:
                    `${item.type.toUpperCase()}: ${base}`,

                candidates
            };
        }

        return null;
    }


    // =========================================================
    // SCREEN
    // =========================================================

    function detectScreen(text) {

        const n =
            norm(text);

        let m =
            n.match(
                /\b(?:man hinh|screen)\b.{0,45}?\b(\d{1,2}(?:\.\d+)?)\s*(?:inch|in|")\b/
            );

        if (!m) {

            const matches = [

                ...n.matchAll(
                    /\b(1[0-8](?:\.\d+)?)\s*(?:inch|in|")\b/g
                )

            ];

            if (
                matches.length
            ) {

                m =
                    matches[
                        matches.length - 1
                    ];
            }
        }

        if (!m) {
            return null;
        }

        const size =
            Number(m[1]);

        if (
            size < 10 ||
            size > 20
        ) {
            return null;
        }

        const sizeText =
            Number.isInteger(size)

                ? String(size)

                : String(size)
                    .replace(/0+$/, '')
                    .replace(/\.$/, '');

        const values = [

            {
                display:
                    `${sizeText} inch`,

                candidates: [

                    `${sizeText} inch`,

                    `${sizeText} inches`,

                    `${sizeText}-inch`,

                    `${sizeText}"`,

                    `${sizeText} in`

                ]
            }
        ];

        if (
            size < 15
        ) {

            values.push({

                display:
                    'Dưới 15 inch',

                candidates: [

                    'Dưới 15 inch',

                    'Duoi 15 inch'

                ]
            });
        }

        else if (
            size > 15
        ) {

            values.push({

                display:
                    'Trên 15 inch',

                candidates: [

                    'Trên 15 inch',

                    'Tren 15 inch'

                ]
            });
        }

        return {
            size,
            values
        };
    }


    // =========================================================
    // RESOLUTION
    // =========================================================

    function detectResolution(text) {

        const n =
            norm(text);

        const rules = [

            [
                /\bliquid\s+retina\s+xdr\b/,
                ['Liquid Retina XDR']
            ],

            [
                /\bpixelsense(?:\s+display)?\b/,
                ['PixelSense Display']
            ],

            [
                /\bwuxga\+\+\b/,
                ['WUXGA++']
            ],

            [
                /\bwuxga\+\b/,
                ['WUXGA+']
            ],

            [
                /\bwuxga\b|1920\s*x\s*1200/,
                ['WUXGA']
            ],

            [
                /\bwxga\+\b/,
                ['WXGA+']
            ],

            [
                /\boled\s*3\.2k\b/,
                ['OLED 3.2K']
            ],

            [
                /\b3\.8k\b/,
                ['Màn hình 3.8K']
            ],

            [
                /\b3\.5k\b/,
                ['Màn hình 3.5K']
            ],

            [
                /\b3k\b/,
                ['Màn hình 3K']
            ],

            [
                /\b2\.8k\b|\b2k8\b/,
                [
                    'Màn hình 2.8K',
                    'Màn hình 2K8'
                ]
            ],

            [
                /\b2\.5k\b/,
                ['Màn hình 2.5K']
            ],

            [
                /\b2k\b|2560\s*x\s*1600|2560\s*x\s*1440|2256\s*x\s*1504/,
                ['Màn hình 2K']
            ],

            [
                /\bqhd\+\b/,
                ['QHD+']
            ],

            [
                /\bfhd\+\b|\bfull\s*hd\+\b/,
                ['Full HD+']
            ],

            [
                /\bfhd\b|\bfull hd\b|1920\s*x\s*1080/,
                ['Full HD']
            ],

            [
                /\bhd\+\b/,
                ['HD+']
            ],

            [
                /\bhd\b/,
                ['HD']
            ],

            [
                /\b4k\b|3840\s*x\s*2160/,
                ['Màn hình 4K']
            ]
        ];

        for (
            const [
                regex,
                candidates
            ]
            of rules
        ) {

            if (
                regex.test(n)
            ) {

                return {

                    display:
                        candidates[0],

                    candidates
                };
            }
        }

        return null;
    }


    // =========================================================
    // COLOR
    // =========================================================

    function detectColor(text) {

        const n =
            ` ${norm(text)} `;

        const colors = [

            [
                'Vàng Dune',
                [
                    'vang dune',
                    'dune'
                ]
            ],

            [
                'Vàng Đồng',
                [
                    'vang dong'
                ]
            ],

            [
                'Vàng Hồng',
                [
                    'vang hong'
                ]
            ],

            [
                'Hồng Vàng',
                [
                    'hong vang'
                ]
            ],

            [
                'Rose Gold',
                [
                    'rose gold'
                ]
            ],

            [
                'Xanh bạc hà',
                [
                    'xanh bac ha',
                    'mint'
                ]
            ],

            [
                'Xanh dương',
                [
                    'xanh duong',
                    'blue'
                ]
            ],

            [
                'Xanh lá',
                [
                    'xanh la',
                    'green'
                ]
            ],

            [
                'Xanh Đen',
                [
                    'xanh den'
                ]
            ],

            [
                'Nâu gỗ',
                [
                    'nau go'
                ]
            ],

            [
                'Midnight',
                [
                    'midnight'
                ]
            ],

            [
                'Starlight',
                [
                    'starlight'
                ]
            ],

            [
                'Bạc',
                [
                    'mau bac',
                    'silver',
                    ' bac '
                ]
            ],

            [
                'Đen',
                [
                    'mau den',
                    'black',
                    ' den '
                ]
            ],

            [
                'Đỏ',
                [
                    'mau do',
                    'red',
                    ' do '
                ]
            ],

            [
                'Hồng',
                [
                    'mau hong',
                    'pink',
                    ' hong '
                ]
            ],

            [
                'Tím',
                [
                    'mau tim',
                    'purple',
                    ' tim '
                ]
            ],

            [
                'Trắng',
                [
                    'mau trang',
                    'white',
                    ' trang '
                ]
            ],

            [
                'Vàng',
                [
                    'mau vang',
                    'gold',
                    ' vang '
                ]
            ],

            [
                'Xám',
                [
                    'mau xam',
                    'gray',
                    'grey',
                    ' xam '
                ]
            ],

            [
                'Xanh',
                [
                    'mau xanh',
                    ' xanh '
                ]
            ],

            [
                'Be',
                [
                    'mau be',
                    'beige',
                    ' be '
                ]
            ]
        ];

        for (
            const [
                display,
                aliases
            ]
            of colors
        ) {

            const found =
                aliases.some(
                    alias => {

                        const a =
                            norm(alias);

                        if (
                            a.includes(' ')
                        ) {

                            return (
                                n.includes(a)
                            );
                        }

                        return (
                            n.includes(
                                ` ${a} `
                            )
                        );
                    }
                );

            if (found) {

                return {

                    display,

                    candidates: [
                        display
                    ]
                };
            }
        }

        return null;
    }


    // =========================================================
    // PRICE BAND
    // USE SALE PRICE
    // =========================================================

    function priceBand(value) {

        if (
            !Number.isFinite(value)
        ) {
            return null;
        }

        const million =
            value /
            1000000;

        let labels;

        if (
            million < 5
        ) {

            labels = [
                'Dưới 5 triệu'
            ];

        }

        else if (
            million < 10
        ) {

            labels = [
                '5 - 10 triệu'
            ];

        }

        else if (
            million < 15
        ) {

            labels = [
                '10 - 15 triệu'
            ];

        }

        else if (
            million < 20
        ) {

            labels = [
                '15 - 20 triệu'
            ];

        }

        else if (
            million < 30
        ) {

            labels = [
                'Trên 20 triệu'
            ];

        }

        else {

            labels = [

                'Trên 30 triệu',

                'Trên 20 triệu'

            ];
        }

        return {

            display:
                labels[0],

            candidates:
                labels
        };
    }


    // =========================================================
    // PARSER
    // =========================================================

    function parseNatural(text) {

        const cpu =
            detectCpu(text);

        const ram =
            detectRam(text);

        const storage =
            detectStorage(text);

        const screen =
            detectScreen(text);

        const resolution =
            detectResolution(text);

        const color =
            detectColor(text);

        const prices =
            detectPrices(text);

        const band =
            priceBand(
                prices.sale
            );

        const attributes =
            [];

        if (color) {

            attributes.push({

                taxonomy:
                    'pa_mau-sac',

                name:
                    'Màu sắc',

                values:
                    [color]

            });
        }

        if (storage) {

            attributes.push({

                taxonomy:
                    'pa_bo-nho-trong',

                name:
                    'Bộ nhớ trong',

                values:
                    [storage]

            });
        }

        if (cpu) {

            attributes.push({

                taxonomy:
                    'pa_cpu',

                name:
                    'CPU',

                values:
                    [cpu]

            });
        }

        if (ram) {

            attributes.push({

                taxonomy:
                    'pa_dung-luong-ram',

                name:
                    'Dung lượng RAM',

                values:
                    [ram]

            });
        }

        if (screen) {

            attributes.push({

                taxonomy:
                    'pa_man-hinh',

                name:
                    'Màn hình',

                values:
                    screen.values

            });
        }

        if (resolution) {

            attributes.push({

                taxonomy:
                    'pa_do-phan-giai',

                name:
                    'Độ phân giải',

                values:
                    [resolution]

            });
        }

        if (band) {

            attributes.push({

                taxonomy:
                    'pa_gia',

                name:
                    'Giá',

                values:
                    [band]

            });
        }

        return {

            raw:
                text,

            prices,

            attributes
        };
    }


    // =========================================================
    // ATTRIBUTE BOX
    // =========================================================

    function getAttributeBox(
        taxonomy
    ) {

        return document.querySelector(

            `#product_attributes .woocommerce_attribute[data-taxonomy="${taxonomy}"]`

        );
    }

    function openAttributeBox(
        box
    ) {

        if (!box) {
            return;
        }

        box.classList.remove(
            'closed'
        );

        const content =
            box.querySelector(
                '.woocommerce_attribute_data'
            );

        if (content) {

            content.classList.remove(
                'hidden'
            );

            content.style.display =
                'block';
        }

        const handle =
            box.querySelector(
                '.handlediv'
            );

        if (handle) {

            handle.setAttribute(
                'aria-expanded',
                'true'
            );
        }
    }


    // =========================================================
    // MATCH SCORE
    // =========================================================

    function score(
        optionText,
        candidateText
    ) {

        const option =
            norm(optionText);

        const candidate =
            norm(candidateText);

        if (
            !option ||
            !candidate
        ) {
            return 0;
        }

        if (
            option === candidate
        ) {
            return 100;
        }

        if (
            compact(option) ===
            compact(candidate)
        ) {
            return 95;
        }

        const loose =
            value =>
                compact(value)
                    .replace(
                        /[:\-_/]/g,
                        ''
                    );

        if (
            loose(option) ===
            loose(candidate)
        ) {
            return 90;
        }

        return 0;
    }


    // =========================================================
    // SELECTWOO HELPERS
    // =========================================================

    function getSelectEngine(
        select
    ) {

        if (
            !$ ||
            !select
        ) {
            return null;
        }

        try {

            if (
                typeof $(select).selectWoo ===
                'function'
            ) {

                return 'selectWoo';
            }

        }
        catch (_) {}

        try {

            if (
                typeof $(select).select2 ===
                'function'
            ) {

                return 'select2';
            }

        }
        catch (_) {}

        return null;
    }

    function openSelectDropdown(
        select
    ) {

        const engine =
            getSelectEngine(
                select
            );

        if (!engine) {
            return false;
        }

        try {

            $(select)[engine](
                'open'
            );

            restoreScrollPosition();

            return true;
        }

        catch (error) {

            console.error(
                '[SoundHub] Open dropdown error:',
                error
            );

            return false;
        }
    }

    function closeSelectDropdown(
        select
    ) {

        const engine =
            getSelectEngine(
                select
            );

        if (!engine) {
            return;
        }

        try {

            $(select)[engine](
                'close'
            );

            restoreScrollPosition();

        }
        catch (_) {}
    }

    function getOpenDropdown() {

        return document.querySelector(
            '.select2-container--open'
        );
    }

    function getSearchInput() {

        const open =
            getOpenDropdown();

        if (!open) {
            return null;
        }

        const input =
            open.querySelector(
                '.select2-search__field'
            );

        if (input) {
            return input;
        }

        return document.querySelector(
            '.select2-container--open .select2-search__field'
        );
    }

    function getOpenResults() {

        return [

            ...document.querySelectorAll(
                '.select2-container--open .select2-results__option'
            )

        ].filter(
            option => {

                if (
                    option.getAttribute(
                        'aria-disabled'
                    ) === 'true'
                ) {
                    return false;
                }

                if (
                    option.classList.contains(
                        'loading-results'
                    )
                ) {
                    return false;
                }

                return true;
            }
        );
    }


    // =========================================================
    // TYPE SEARCH
    // =========================================================

    function typeSearch(
        input,
        text
    ) {

        if (!input) {
            return;
        }

        try {

            input.focus({
                preventScroll: true
            });

        }
        catch (_) {

            input.focus();

            restoreScrollPosition();
        }

        input.value =
            '';

        input.dispatchEvent(
            new Event(
                'input',
                {
                    bubbles: true
                }
            )
        );

        if ($) {

            $(input)
                .trigger('input');
        }

        restoreScrollPosition();

        input.value =
            text;

        input.dispatchEvent(
            new Event(
                'input',
                {
                    bubbles: true
                }
            )
        );

        input.dispatchEvent(
            new KeyboardEvent(
                'keyup',
                {
                    bubbles: true,
                    cancelable: true,
                    key: 'a',
                    code: 'KeyA',
                    keyCode: 65,
                    which: 65
                }
            )
        );

        if ($) {

            $(input)
                .trigger('input');

            const event =
                $.Event(
                    'keyup'
                );

            event.which =
                65;

            event.keyCode =
                65;

            $(input)
                .trigger(
                    event
                );
        }

        restoreScrollPosition();
    }


    // =========================================================
    // WAIT RESULT
    // =========================================================

    async function waitForResult(
        candidate,
        timeout = 4000
    ) {

        const start =
            Date.now();

        while (
            Date.now() -
            start <
            timeout
        ) {

            const options =
                getOpenResults();

            for (
                const option
                of options
            ) {

                if (
                    score(
                        option.textContent,
                        candidate
                    ) > 0
                ) {

                    return option;
                }
            }

            restoreScrollPosition();

            await sleep(100);
        }

        return null;
    }


    // =========================================================
    // CLICK RESULT
    // =========================================================

    async function clickResult(
        select,
        result,
        candidate
    ) {

        if (!result) {
            return null;
        }

        console.log(
            '[SoundHub] Clicking result:',
            result.textContent.trim()
        );

        try {

            if ($) {

                $(result)
                    .trigger(
                        'mouseup'
                    );
            }

        }
        catch (error) {

            console.warn(
                '[SoundHub] jQuery mouseup failed:',
                error
            );
        }

        restoreScrollPosition();

        await sleep(150);

        let selected =

            Array.from(
                select.selectedOptions
            )
            .find(
                option =>
                    score(
                        option.textContent,
                        candidate
                    ) > 0
            );

        if (selected) {

            restoreScrollPosition();

            return {

                ok:
                    true,

                text:
                    selected
                        .textContent
                        .trim(),

                value:
                    selected.value
            };
        }

        try {

            result.dispatchEvent(

                new MouseEvent(
                    'mousedown',
                    {
                        bubbles:
                            true,

                        cancelable:
                            true
                    }
                )

            );

            result.dispatchEvent(

                new MouseEvent(
                    'mouseup',
                    {
                        bubbles:
                            true,

                        cancelable:
                            true
                    }
                )

            );

        }
        catch (error) {

            console.warn(
                '[SoundHub] Native MouseEvent failed:',
                error
            );
        }

        restoreScrollPosition();

        await sleep(150);

        try {

            result.click();

        }
        catch (error) {

            console.warn(
                '[SoundHub] result.click failed:',
                error
            );
        }

        restoreScrollPosition();

        await sleep(250);

        selected =

            Array.from(
                select.selectedOptions
            )
            .find(
                option =>
                    score(
                        option.textContent,
                        candidate
                    ) > 0
            );

        restoreScrollPosition();

        if (selected) {

            console.log(
                '[SoundHub] Selected:',
                selected.textContent.trim()
            );

            return {

                ok:
                    true,

                text:
                    selected
                        .textContent
                        .trim(),

                value:
                    selected.value
            };
        }

        console.warn(
            '[SoundHub] Click xong nhưng select chưa nhận:',
            candidate
        );

        return null;
    }


    // =========================================================
    // CHOOSE TERM
    // =========================================================

    async function chooseTerm(
        select,
        candidateTexts
    ) {

        if (
            !select ||
            !$
        ) {

            return {

                ok:
                    false,

                reason:
                    'Không tìm thấy dropdown.'

            };
        }

        const candidates = [

            ...new Set(

                (candidateTexts || [])
                    .filter(Boolean)

            )

        ];

        console.log(
            '[SoundHub] Candidates:',
            candidates
        );


        // =====================================================
        // EXISTING OPTION
        // =====================================================

        for (
            const candidate
            of candidates
        ) {

            const existing =

                Array.from(
                    select.options
                )
                .find(
                    option =>
                        score(
                            option.textContent,
                            candidate
                        ) > 0
                );

            if (existing) {

                console.log(
                    '[SoundHub] Existing option:',
                    existing.textContent
                );

                existing.selected =
                    true;

                $(select)
                    .trigger(
                        'change'
                    );

                restoreScrollPosition();

                await sleep(100);

                return {

                    ok:
                        true,

                    text:
                        existing
                            .textContent
                            .trim(),

                    value:
                        existing.value
                };
            }
        }


        // =====================================================
        // AJAX SEARCH
        // =====================================================

        for (
            const candidate
            of candidates
        ) {

            console.log(
                '[SoundHub] Search:',
                candidate
            );

            const opened =
                openSelectDropdown(
                    select
                );

            restoreScrollPosition();

            if (!opened) {

                console.warn(
                    '[SoundHub] Không mở được SelectWoo'
                );

                continue;
            }

            await sleep(250);

            restoreScrollPosition();

            const search =
                getSearchInput();

            if (!search) {

                console.warn(
                    '[SoundHub] Không tìm thấy search input'
                );

                closeSelectDropdown(
                    select
                );

                await sleep(120);

                restoreScrollPosition();

                continue;
            }

            typeSearch(
                search,
                candidate
            );

            restoreScrollPosition();

            const result =
                await waitForResult(
                    candidate,
                    4000
                );

            restoreScrollPosition();

            if (!result) {

                console.warn(
                    '[SoundHub] Không tìm thấy result:',
                    candidate
                );

                closeSelectDropdown(
                    select
                );

                await sleep(150);

                restoreScrollPosition();

                continue;
            }

            console.log(
                '[SoundHub] Found:',
                result
                    .textContent
                    .trim()
            );

            const selected =
                await clickResult(
                    select,
                    result,
                    candidate
                );

            restoreScrollPosition();

            if (selected) {

                console.log(
                    '[SoundHub] Selected:',
                    selected.text
                );

                closeSelectDropdown(
                    select
                );

                restoreScrollPosition();

                return selected;
            }

            closeSelectDropdown(
                select
            );

            await sleep(150);

            restoreScrollPosition();
        }

        return {

            ok:
                false,

            reason:
                `Không tìm thấy preset: ${candidates.join(' / ')}`

        };
    }


    // =========================================================
    // RESTORE SELECT
    // =========================================================

    function restoreSelect(
        select,
        snapshot
    ) {

        if (
            !select ||
            !$
        ) {
            return;
        }

        const values =
            new Set(

                Array.from(
                    select.options
                )
                .map(
                    option =>
                        String(
                            option.value
                        )
                )

            );

        for (
            const item
            of snapshot
        ) {

            if (
                !values.has(
                    String(
                        item.value
                    )
                )
            ) {

                select.add(

                    new Option(

                        item.text,

                        item.value,

                        true,

                        true

                    )

                );
            }
        }

        $(select)
            .val(
                snapshot.map(
                    item =>
                        String(
                            item.value
                        )
                )
            )
            .trigger(
                'change'
            );

        restoreScrollPosition();
    }


    // =========================================================
    // REPLACE ATTRIBUTE
    // =========================================================

    async function replaceAttribute(
        attribute
    ) {

        const box =
            getAttributeBox(
                attribute.taxonomy
            );

        if (!box) {

            return {

                ok:
                    false,

                taxonomy:
                    attribute.taxonomy,

                name:
                    attribute.name,

                reason:
                    'Thuộc tính này chưa được thêm vào sản phẩm.'

            };
        }

        openAttributeBox(
            box
        );

        restoreScrollPosition();

        await sleep(100);

        const select =
            box.querySelector(
                'select.attribute_values'
            );

        if (!select) {

            return {

                ok:
                    false,

                taxonomy:
                    attribute.taxonomy,

                name:
                    attribute.name,

                reason:
                    'Không tìm thấy ô Giá trị(s).'

            };
        }

        const snapshot =

            Array.from(
                select.selectedOptions
            )
            .map(
                option => ({

                    value:
                        option.value,

                    text:
                        option
                            .textContent
                            .trim()

                })
            );

        $(select)
            .val(null)
            .trigger(
                'change'
            );

        restoreScrollPosition();

        await sleep(120);

        const resolved =
            [];

        for (
            const desired
            of attribute.values
        ) {

            const result =
                await chooseTerm(

                    select,

                    desired.candidates

                );

            restoreScrollPosition();

            if (!result.ok) {

                restoreSelect(
                    select,
                    snapshot
                );

                restoreScrollPosition();

                return {

                    ok:
                        false,

                    taxonomy:
                        attribute.taxonomy,

                    name:
                        attribute.name,

                    reason:
                        result.reason,

                    restored:
                        true

                };
            }

            resolved.push(
                result
            );
        }

        $(select)
            .trigger(
                'change'
            );

        restoreScrollPosition();

        return {

            ok:
                true,

            taxonomy:
                attribute.taxonomy,

            name:
                attribute.name,

            resolved
        };
    }


    // =========================================================
    // SAVE ATTRIBUTES
    // =========================================================

    async function saveAttributes() {

        const button =
            document.querySelector(
                '#product_attributes .save_attributes'
            );

        if (!button) {

            return {

                ok:
                    false,

                reason:
                    'Không thấy nút Lưu thuộc tính.'

            };
        }

        restoreScrollPosition();

        button.click();

        restoreScrollPosition();

        if (
            $ &&
            $.active !== undefined
        ) {

            let guard =
                0;

            while (
                $.active > 0 &&
                guard < 60
            ) {

                restoreScrollPosition();

                await sleep(100);

                guard++;
            }

        }

        else {

            await sleep(1200);
        }

        await restoreScrollPositionDelayed();

        return {
            ok: true
        };
    }


    // =========================================================
    // VARIATION TAXONOMY
    // =========================================================

    function getVariationTaxonomies() {

        const result =
            new Set();

        document.querySelectorAll(

            '#variable_product_options .woocommerce_variation h3 select[name^="attribute_"]'

        )
        .forEach(
            select => {

                const match =
                    select.name.match(
                        /^attribute_(pa_[^\[]+)/
                    );

                if (match) {

                    result.add(
                        match[1]
                    );
                }
            }
        );

        return result;
    }

    function getResolvedMap(
        attributeResults
    ) {

        const map =
            new Map();

        for (
            const result
            of attributeResults
        ) {

            if (
                result.ok &&
                Array.isArray(
                    result.resolved
                )
            ) {

                map.set(

                    result.taxonomy,

                    result.resolved.map(
                        item =>
                            norm(
                                item.text
                            )
                    )

                );
            }
        }

        return map;
    }


    // =========================================================
    // FIND VARIATION - v2.5
    // Neu chi co 1 bien the: cap nhat MAU trong bien the
    // sau khi thay mau o thuoc tinh, ROI moi dien gia.
    // Khong xoa hay tao lai bien the.
    // =========================================================

    function findVariation(attributeResults) {
        const variations = Array.from(document.querySelectorAll(
            '#variable_product_options .woocommerce_variation'
        ));

        if (!variations.length) {
            return { ok: false, reason: 'Chua co bien the nao.' };
        }

        const resolved = getResolvedMap(attributeResults);
        const taxonomies = getVariationTaxonomies();
        const common = Array.from(taxonomies)
            .filter(taxonomy => resolved.has(taxonomy));

        const findSelect = (variation, taxonomy) =>
            Array.from(variation.querySelectorAll(
                'select[name^="attribute_"]'
            )).find(el => el.name.startsWith(
                `attribute_${taxonomy}[`
            ));

        // Keep matching logic of v2.4 where possible.
        const matches = variation => common.every(taxonomy => {
            const select = findSelect(variation, taxonomy);
            if (!select || !select.value) return false;
            const option = select.selectedOptions[0];
            return Boolean(option && (resolved.get(taxonomy) || [])
                .includes(norm(option.textContent)));
        });

        if (common.length) {
            const matching = variations.filter(matches);
            if (matching.length === 1) {
                return { ok: true, variation: matching[0] };
            }
            if (matching.length > 1) {
                return {
                    ok: false,
                    reason: `Co ${matching.length} bien the trung khop. Khong tu chon.`
                };
            }
        }

        // Only safe to change an existing variation if there is exactly one.
        if (variations.length !== 1) {
            return {
                ok: false,
                reason: 'Khong tim duoc bien the khop. San pham co nhieu bien the; vui long kiem tra thu cong.'
            };
        }

        const variation = variations[0];
        const colorResult = attributeResults.find(item =>
            item.taxonomy === 'pa_mau-sac'
        );

        // If color was detected but updating parent attribute failed,
        // absolutely do not write the new price to the old variation.
        if (colorResult && !colorResult.ok) {
            return {
                ok: false,
                reason: 'Chon mau o Thuoc tinh that bai. Khong cap nhat gia cu.'
            };
        }

        if (colorResult && colorResult.ok) {
            const select = findSelect(variation, 'pa_mau-sac');
            const parentBox = getAttributeBox('pa_mau-sac');
            const parentSelect = parentBox?.querySelector(
                'select.attribute_values'
            );
            const colors = parentSelect
                ? Array.from(parentSelect.selectedOptions)
                : [];

            if (!select || colors.length !== 1 || !colors[0].value) {
                return {
                    ok: false,
                    reason: 'Khong xac minh duoc duy nhat mau moi trong Thuoc tinh va Bien the.'
                };
            }

            const target = norm(colors[0].textContent);
            const expected = colorResult.resolved.map(x => norm(x.text));
            if (!expected.includes(target)) {
                return {
                    ok: false,
                    reason: 'Mau Thuoc tinh khac voi mau da nhan dien. Khong doi bien the.'
                };
            }

            // The parent attribute stores term IDs, while variation options
            // typically store slugs. Match by DISPLAY TEXT, not by ID.
            const option = Array.from(select.options).find(op =>
                op.value && norm(op.textContent) === target
            );

            if (!option) {
                return {
                    ok: false,
                    reason: `Bien the chua co lua chon mau "${colors[0].textContent.trim()}". Hay kiem tra sau khi luu Thuoc tinh; gia chua duoc thay.`
                };
            }

            if (select.value !== option.value) {
                select.value = option.value;
                fire(select);
                variation.classList.add('variation-needs-update');
                restoreScrollPosition();
            }

            if (select.value !== option.value) {
                return {
                    ok: false,
                    reason: 'Khong the doi mau trong bien the. Gia chua duoc thay.'
                };
            }
        }

        // Other variation attributes must still match after changing color.
        if (common.length && !matches(variation)) {
            return {
                ok: false,
                reason: 'Bien the con thuoc tinh khong khop (CPU/RAM/SSD/...). Khong dien gia vao bien the sai.'
            };
        }

        return { ok: true, variation };
    }


    // =========================================================
    // SET VARIATION PRICE
    // REGULAR = RANDOM HIGHER PRICE
    // SALE = INPUT PRICE
    // =========================================================

    function setVariationPrice(
        variation,
        regular,
        sale
    ) {

        const result = {

            regular:
                false,

            sale:
                false

        };

        if (regular) {

            const input =
                variation.querySelector(

                    'input[name^="variable_regular_price["]'

                );

            if (input) {

                setValue(
                    input,
                    regular
                );

                result.regular =
                    true;
            }
        }

        if (sale) {

            const input =
                variation.querySelector(

                    'input[name^="variable_sale_price["]'

                );

            if (input) {

                setValue(
                    input,
                    sale
                );

                result.sale =
                    true;
            }
        }

        variation.classList.add(
            'variation-needs-update'
        );

        restoreScrollPosition();

        return result;
    }


    // =========================================================
    // SAVE VARIATIONS
    // =========================================================

    async function saveVariations() {

        const button =
            document.querySelector(

                '#variable_product_options .save-variation-changes'

            );

        if (!button) {

            return {

                ok:
                    false,

                reason:
                    'Không thấy nút Lưu thay đổi biến thể.'

            };
        }

        restoreScrollPosition();

        button.click();

        restoreScrollPosition();

        if (
            $ &&
            $.active !== undefined
        ) {

            let guard =
                0;

            while (
                $.active > 0 &&
                guard < 60
            ) {

                restoreScrollPosition();

                await sleep(100);

                guard++;
            }

        }

        else {

            await sleep(1200);
        }

        await restoreScrollPositionDelayed();

        return {
            ok: true
        };
    }


    // =========================================================
    // PREVIEW
    // =========================================================

    function previewHtml(
        parsed
    ) {

        if (
            !parsed.attributes.length &&
            !parsed.prices.regular &&
            !parsed.prices.sale
        ) {

            return `

                <div class="sh-warn">

                    Không nhận diện được dữ liệu.

                </div>

            `;
        }

        let html =
            '<div class="sh-grid">';

        for (
            const attribute
            of parsed.attributes
        ) {

            html += `

                <div class="sh-row">

                    <b>
                        ${esc(attribute.name)}
                    </b>

                    <span>
                        ${esc(
                            attribute.values
                                .map(
                                    value =>
                                        value.display
                                )
                                .join(' + ')
                        )}
                    </span>

                </div>

            `;
        }

        if (
            parsed.prices.sale
        ) {

            html += `

                <div class="sh-row sh-price">

                    <b>
                        Giá ưu đãi
                    </b>

                    <span>
                        ${esc(
                            money(
                                parsed.prices.sale
                            )
                        )}
                    </span>

                </div>

            `;
        }

        if (
            parsed.prices.regular
        ) {

            html += `

                <div class="sh-row sh-price">

                    <b>
                        Giá thường
                    </b>

                    <span>
                        ${esc(
                            money(
                                parsed.prices.regular
                            )
                        )}
                    </span>

                </div>

            `;

            html += `

                <div class="sh-row">

                    <b>
                        Hệ số random
                    </b>

                    <span>
                        ×${esc(
                            Number(
                                parsed.prices.multiplier
                            ).toFixed(2)
                        )}
                    </span>

                </div>

            `;
        }

        html +=
            '</div>';

        return html;
    }

    function logHtml(
        logs
    ) {

        return logs.map(
            item => {

                const icon =
                    item.type === 'ok'
                        ? '✅'
                        : item.type === 'warn'
                            ? '⚠️'
                            : '❌';

                return `

                    <div class="sh-${item.type}">

                        ${icon}
                        ${esc(item.text)}

                    </div>

                `;
            }
        )
        .join('');
    }


    // =========================================================
    // APPLY
    // =========================================================

    async function applyParsed(
        parsed,
        options,
        resultBox,
        applyButton
    ) {

        saveScrollPosition();

        const logs =
            [];

        const attributeResults =
            [];

        applyButton.disabled =
            true;

        applyButton.textContent =
            'ĐANG XỬ LÝ...';

        for (
            const attribute
            of parsed.attributes
        ) {

            resultBox.innerHTML =
                logHtml([
                    ...logs,
                    {
                        type:
                            'warn',

                        text:
                            `Đang xử lý ${attribute.name}...`
                    }
                ]);

            const result =
                await replaceAttribute(
                    attribute
                );

            await restoreScrollPositionDelayed();

            attributeResults.push(
                result
            );

            if (
                result.ok
            ) {

                logs.push({

                    type:
                        'ok',

                    text:
                        `${attribute.name}: ${
                            result.resolved
                                .map(
                                    item =>
                                        item.text
                                )
                                .join(' + ')
                        }`

                });

            }

            else {

                logs.push({

                    type:
                        'error',

                    text:
                        `${attribute.name}: ${result.reason}${
                            result.restored
                                ? ' - đã khôi phục giá trị cũ'
                                : ''
                        }`

                });
            }
        }


        // =====================================================
        // SAVE ATTRIBUTES
        // =====================================================

        if (
            attributeResults.some(
                result =>
                    result.ok
            ) &&
            options.saveAttributes
        ) {

            const saved =
                await saveAttributes();

            await restoreScrollPositionDelayed();

            if (
                saved.ok
            ) {

                logs.push({

                    type:
                        'ok',

                    text:
                        'Đã lưu thuộc tính.'

                });

            }

            else {

                logs.push({

                    type:
                        'warn',

                    text:
                        saved.reason

                });
            }
        }


        // =====================================================
        // VARIATION PRICE
        // =====================================================

        if (
            options.updateVariationPrice &&
            (
                parsed.prices.regular ||
                parsed.prices.sale
            )
        ) {

            await sleep(500);

            restoreScrollPosition();

            const match =
                findVariation(
                    attributeResults
                );

            if (
                !match.ok
            ) {

                logs.push({

                    type:
                        'warn',

                    text:
                        `Giá biến thể chưa thay: ${match.reason}`

                });

            }

            else {

                const changed =
                    setVariationPrice(

                        match.variation,

                        parsed.prices.regular,

                        parsed.prices.sale

                    );

                await restoreScrollPositionDelayed();

                if (
                    parsed.prices.regular &&
                    changed.regular
                ) {

                    logs.push({

                        type:
                            'ok',

                        text:
                            `Giá thường: ${
                                money(
                                    parsed.prices.regular
                                )
                            }`

                    });
                }

                if (
                    parsed.prices.sale &&
                    changed.sale
                ) {

                    logs.push({

                        type:
                            'ok',

                        text:
                            `Giá ưu đãi: ${
                                money(
                                    parsed.prices.sale
                                )
                            }`

                    });
                }

                if (
                    options.saveVariations &&
                    (
                        changed.regular ||
                        changed.sale
                    )
                ) {

                    const saved =
                        await saveVariations();

                    await restoreScrollPositionDelayed();

                    if (
                        saved.ok
                    ) {

                        logs.push({

                            type:
                                'ok',

                            text:
                                'Đã lưu biến thể.'

                        });

                    }

                    else {

                        logs.push({

                            type:
                                'warn',

                            text:
                                saved.reason

                        });
                    }
                }
            }
        }

        resultBox.innerHTML =
            logHtml(
                logs
            );

        await restoreScrollPositionDelayed();

        applyButton.disabled =
            false;

        applyButton.textContent =
            'ÁP DỤNG';
    }


    // =========================================================
    // CSS
    // =========================================================

    function injectStyles() {

        if (
            document.getElementById(
                'soundhub-auto-attr-style-v250'
            )
        ) {
            return;
        }

        const style =
            document.createElement(
                'style'
            );

        style.id =
            'soundhub-auto-attr-style-v250';

        style.textContent = `

            #${BTN_ID} {

                position: fixed !important;
                right: 28px !important;
                top: 92px !important;
                z-index: 2147483646 !important;
                background: #111827 !important;
                color: #fff !important;
                border: 0 !important;
                border-radius: 10px !important;
                padding: 13px 17px !important;
                font-size: 14px !important;
                font-weight: 700 !important;
                cursor: pointer !important;
                box-shadow:
                    0 8px 28px
                    rgba(0,0,0,.30) !important;

            }

            #${UI_ID} {

                position: fixed;
                inset: 0;
                z-index: 2147483647;
                background:
                    rgba(0,0,0,.58);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
                font-family:
                    Arial,
                    sans-serif;

            }

            #${UI_ID} .sh-card {

                width:
                    min(
                        800px,
                        96vw
                    );
                max-height:
                    90vh;
                overflow: auto;
                background:
                    #fff;
                border-radius:
                    16px;
                padding:
                    22px;
                box-shadow:
                    0 22px 70px
                    rgba(0,0,0,.35);

            }

            #${UI_ID} .sh-head {

                display: flex;
                align-items: center;
                justify-content:
                    space-between;
                gap: 15px;

            }

            #${UI_ID} h2 {

                margin: 0;
                font-size: 21px;

            }

            #${UI_ID} .sh-close {

                width: 36px;
                height: 36px;
                border: 0;
                border-radius: 9px;
                background:
                    #f3f4f6;
                font-size: 20px;
                cursor: pointer;

            }

            #${UI_ID} .sh-desc {

                margin-top: 10px;
                color:
                    #4b5563;
                font-size: 13px;
                line-height: 1.55;

            }

            #${UI_ID} textarea {

                width: 100%;
                min-height:
                    130px;
                box-sizing:
                    border-box;
                margin-top:
                    12px;
                border:
                    1px solid #d1d5db;
                border-radius:
                    10px;
                padding:
                    12px;
                font-size:
                    14px;
                line-height:
                    1.5;

            }

            #${UI_ID} .sh-actions {

                display: flex;
                gap: 10px;
                margin-top:
                    12px;

            }

            #${UI_ID} .sh-button {

                border: 0;
                border-radius:
                    9px;
                padding:
                    11px 15px;
                font-weight:
                    700;
                cursor: pointer;

            }

            #${UI_ID} .sh-parse {

                background:
                    #111827;
                color:
                    #fff;

            }

            #${UI_ID} .sh-apply {

                background:
                    #007bff;
                color:
                    #fff;

            }

            #${UI_ID} .sh-apply:disabled {

                opacity:
                    .45;

            }

            #${UI_ID} .sh-options {

                margin-top:
                    14px;
                display:
                    grid;
                gap:
                    8px;
                padding:
                    12px;
                border-radius:
                    10px;
                background:
                    #f9fafb;
                font-size:
                    13px;

            }

            #${UI_ID} .sh-title {

                margin-top:
                    16px;
                margin-bottom:
                    8px;
                font-size:
                    14px;
                font-weight:
                    700;

            }

            #${UI_ID} .sh-grid {

                border:
                    1px solid #e5e7eb;
                border-radius:
                    10px;
                overflow:
                    hidden;

            }

            #${UI_ID} .sh-row {

                display:
                    grid;
                grid-template-columns:
                    180px 1fr;
                gap:
                    12px;
                padding:
                    9px 12px;
                border-bottom:
                    1px solid #e5e7eb;

            }

            #${UI_ID} .sh-row:last-child {

                border-bottom:
                    0;

            }

            #${UI_ID} .sh-price {

                background:
                    #f0f7ff;

            }

            #${UI_ID} .sh-ok,
            #${UI_ID} .sh-warn,
            #${UI_ID} .sh-error {

                margin-top:
                    8px;
                padding:
                    9px 11px;
                border-radius:
                    8px;
                font-size:
                    13px;
                line-height:
                    1.45;

            }

            #${UI_ID} .sh-ok {

                background:
                    #ecfdf5;
                color:
                    #065f46;

            }

            #${UI_ID} .sh-warn {

                background:
                    #fffbeb;
                color:
                    #92400e;

            }

            #${UI_ID} .sh-error {

                background:
                    #fef2f2;
                color:
                    #991b1b;

            }

            @media (
                max-width: 600px
            ) {

                #${UI_ID} .sh-row {

                    grid-template-columns:
                        1fr;

                }
            }

        `;

        document.head.appendChild(
            style
        );
    }


    // =========================================================
    // UI
    // =========================================================

    function openUI() {

        if (
            document.getElementById(
                UI_ID
            )
        ) {
            return;
        }

        const overlay =
            document.createElement(
                'div'
            );

        overlay.id =
            UI_ID;

        overlay.innerHTML = `

            <div class="sh-card">

                <div class="sh-head">

                    <h2>
                        ⚙ SoundHub – Thuộc tính & Biến thể
                    </h2>

                    <button
                        type="button"
                        class="sh-close"
                    >
                        ×
                    </button>

                </div>

                <div class="sh-desc">

                    Ví dụ:

                    <br>

                    surface laptop 4 (2021)
                    i5-1135G7
                    ram 16gb
                    ssd 512gb
                    màn hình cảm ứng 2k 13.5in
                    giá 14tr8
                    vang dune

                    <br><br>

                    Giá nhập = Giá ưu đãi.
                    Giá thường sẽ tự tăng ngẫu nhiên 10%–19%.

                </div>

                <textarea
                    class="sh-input"
                    placeholder="Paste mô tả sản phẩm vào đây..."
                ></textarea>

                <div class="sh-actions">

                    <button
                        type="button"
                        class="sh-button sh-parse"
                    >
                        PHÂN TÍCH
                    </button>

                    <button
                        type="button"
                        class="sh-button sh-apply"
                        disabled
                    >
                        ÁP DỤNG
                    </button>

                </div>

                <div class="sh-options">

                    <label>

                        <input
                            type="checkbox"
                            class="sh-save-attrs"
                            checked
                        >

                        Tự lưu thuộc tính

                    </label>

                    <label>

                        <input
                            type="checkbox"
                            class="sh-update-price"
                            checked
                        >

                        Cập nhật giá biến thể

                    </label>

                    <label>

                        <input
                            type="checkbox"
                            class="sh-save-vars"
                            checked
                        >

                        Tự lưu thay đổi biến thể

                    </label>

                </div>

                <div class="sh-title">
                    Kết quả nhận diện
                </div>

                <div class="sh-preview">

                    <div class="sh-warn">

                        Chưa phân tích.

                    </div>

                </div>

                <div class="sh-title">
                    Kết quả áp dụng
                </div>

                <div class="sh-results">

                    <div class="sh-warn">

                        Chưa áp dụng.

                    </div>

                </div>

            </div>

        `;

        document.body.appendChild(
            overlay
        );

        const close =
            () =>
                overlay.remove();

        overlay
            .querySelector(
                '.sh-close'
            )
            .addEventListener(
                'click',
                close
            );

        overlay.addEventListener(

            'click',

            event => {

                if (
                    event.target ===
                    overlay
                ) {

                    close();
                }
            }

        );

        const input =
            overlay.querySelector(
                '.sh-input'
            );

        const parseButton =
            overlay.querySelector(
                '.sh-parse'
            );

        const applyButton =
            overlay.querySelector(
                '.sh-apply'
            );

        const preview =
            overlay.querySelector(
                '.sh-preview'
            );

        const results =
            overlay.querySelector(
                '.sh-results'
            );

        let parsed =
            null;


        // =====================================================
        // PARSE
        // =====================================================

        parseButton.addEventListener(

            'click',

            () => {

                const text =
                    input.value.trim();

                if (!text) {

                    parsed =
                        null;

                    applyButton.disabled =
                        true;

                    preview.innerHTML = `

                        <div class="sh-warn">

                            Bạn chưa nhập nội dung.

                        </div>

                    `;

                    return;
                }

                parsed =
                    parseNatural(
                        text
                    );

                preview.innerHTML =
                    previewHtml(
                        parsed
                    );

                results.innerHTML = `

                    <div class="sh-warn">

                        Đã phân tích.
                        Kiểm tra rồi bấm ÁP DỤNG.

                    </div>

                `;

                applyButton.disabled =

                    !parsed.attributes.length &&

                    !parsed.prices.regular &&

                    !parsed.prices.sale;
            }

        );


        // =====================================================
        // APPLY
        // =====================================================

        applyButton.addEventListener(

            'click',

            async () => {

                if (!parsed) {
                    return;
                }

                if (
                    !document.querySelector(
                        '#product_attributes'
                    )
                ) {

                    results.innerHTML = `

                        <div class="sh-error">

                            Không tìm thấy khu vực
                            Thuộc tính WooCommerce.

                        </div>

                    `;

                    return;
                }

                const options = {

                    saveAttributes:

                        overlay
                            .querySelector(
                                '.sh-save-attrs'
                            )
                            .checked,

                    updateVariationPrice:

                        overlay
                            .querySelector(
                                '.sh-update-price'
                            )
                            .checked,

                    saveVariations:

                        overlay
                            .querySelector(
                                '.sh-save-vars'
                            )
                            .checked

                };

                await applyParsed(

                    parsed,

                    options,

                    results,

                    applyButton

                );
            }

        );
    }


    // =========================================================
    // BUTTON
    // =========================================================

    function injectButton() {

        if (
            document.getElementById(
                BTN_ID
            )
        ) {
            return;
        }

        injectStyles();

        const button =
            document.createElement(
                'button'
            );

        button.type =
            'button';

        button.id =
            BTN_ID;

        button.textContent =
            '⚙ THUỘC TÍNH / BIẾN THỂ';

        button.addEventListener(

            'click',

            openUI

        );

        document.body.appendChild(
            button
        );
    }


    // =========================================================
    // BOOT
    // =========================================================

    function boot() {

        injectButton();

        const observer =
            new MutationObserver(
                () => {

                    if (
                        !document.getElementById(
                            BTN_ID
                        ) &&
                        document.body
                    ) {

                        injectButton();
                    }
                }
            );

        observer.observe(

            document.documentElement,

            {
                childList:
                    true,

                subtree:
                    true
            }

        );
    }

    if (
        document.readyState ===
        'loading'
    ) {

        document.addEventListener(

            'DOMContentLoaded',

            boot,

            {
                once:
                    true
            }

        );

    }

    else {

        boot();

    }

})();
