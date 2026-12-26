
 // ==UserScript==
 // @name         SoundHub - Quick Variation Price Editor
 // @namespace    soundhub-tools
 // @version      3.0.0
 // @description  Sua gia bien the duy nhat trong danh sach WooCommerce
 // @match        https://soundhub.vn/wp-admin/edit.php*
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (() => {
   'use strict';

   if (
     new URLSearchParams(location.search)
       .get('post_type') !== 'product'
   ) return;

   if (window.__shVariationPriceV3) return;
   window.__shVariationPriceV3 = true;

   const format = new Intl.NumberFormat('vi-VN');
   let running = false;

   const css = document.createElement('style');

   css.textContent = `
     .shvp-button {
       display: block;
       margin-top: 5px !important;
       padding: 4px 9px !important;
       border: 1px solid #9ac3dd !important;
       border-radius: 6px !important;
       background: #eef8ff !important;
       color: #19669c !important;
       font-size: 11px !important;
       font-weight: 600 !important;
       cursor: pointer;
     }

     .shvp-overlay {
       position: fixed;
       inset: 0;
       z-index: 999999;
       display: grid;
       place-items: center;
       background: #071525bd;
       padding: 16px;
     }

     .shvp-dialog {
       box-sizing: border-box;
       width: min(470px, 100%);
       padding: 25px;
       border-radius: 14px;
       background: white;
       color: #1d2327;
       box-shadow: 0 25px 85px #0006;
     }

     .shvp-dialog * {
       box-sizing: border-box;
     }

     .shvp-dialog h3 {
       margin: 0 0 10px;
       font-size: 20px;
     }

     .shvp-dialog p {
       font-size: 12px;
       line-height: 1.6;
       color: #626970;
     }

     .shvp-dialog label {
       display: block;
       margin: 15px 0 6px;
       font-weight: 600;
       font-size: 13px;
     }

     .shvp-dialog input {
       width: 100%;
       max-width: none;
       padding: 10px 12px;
       min-height: 43px;
       font-size: 16px;
       border: 1px solid #969ca3;
       border-radius: 7px;
     }

     .shvp-dialog input:disabled {
       background: #f3f5f6;
     }

     .shvp-error {
       color: #b32d2e !important;
       font-weight: 600;
       white-space: pre-line;
     }

     .shvp-actions {
       display: flex;
       justify-content: flex-end;
       gap: 8px;
       margin-top: 19px;
     }

     .shvp-actions button {
       padding: 9px 16px;
       border-radius: 6px;
       background: #fff;
       border: 1px solid #949aa0;
       cursor: pointer;
     }

     .shvp-actions .shvp-save {
       background: #2271b1;
       color: #fff;
       border-color: #2271b1;
       font-weight: 700;
     }

     .shvp-actions button:disabled {
       opacity: .55;
       cursor: wait;
     }

     .shvp-frame {
       position: fixed;
       width: 1050px;
       height: 850px;
       left: -20000px;
       top: 0;
       opacity: 0;
       pointer-events: none;
       border: 0;
     }
   `;

   document.head.appendChild(css);

   function parsePrice(value) {
     const text = String(value ?? '').trim();

     if (!text) return '';

     const cleaned = text.replace(/[.\s,]/g, '');

     if (!/^\d+$/.test(cleaned)) {
       throw new Error(
         'Giá phải là số nguyên VND, ví dụ 33500000.'
       );
     }

     const valueNumber = Number(cleaned);

     if (
       !Number.isSafeInteger(valueNumber) ||
       valueNumber < 0
     ) {
       throw new Error('Giá không hợp lệ.');
     }

     return String(valueNumber);
   }

   function prettyPrice(value) {
     return value === ''
       ? ''
       : format.format(Number(value));
   }

   function delay(ms) {
     return new Promise(resolve => setTimeout(resolve, ms));
   }

   async function waitFor(getValue, timeout = 15000) {
     const start = Date.now();

     while (Date.now() - start < timeout) {
       const value = getValue();

       if (value) return value;

       await delay(200);
     }

     throw new Error(
       'Không tải được phần Biến thể của WooCommerce.'
     );
   }

   function getVariationFields(doc) {
     const boxes = [
       ...doc.querySelectorAll(
         '#variable_product_options ' +
         '.woocommerce_variations .woocommerce_variation'
       )
     ];

     if (boxes.length > 1) {
       throw new Error(
         'Sản phẩm có nhiều biến thể. ' +
         'Hãy chỉnh trong trang sản phẩm.'
       );
     }

     if (boxes.length !== 1) {
       return null;
     }

     const nav = doc.querySelector(
       '#variable_product_options .variations-pagenav'
     );

     const next = nav?.querySelector(
       '.next-page, .last-page'
     );

     if (
       next &&
       !next.classList.contains('disabled') &&
       !next.disabled
     ) {
       throw new Error(
         'Sản phẩm có nhiều trang biến thể. ' +
         'Không sửa tự động.'
       );
     }

     const box = boxes[0];

     const regular = box.querySelector(
       'input[name^="variable_regular_price["]'
     );

     const sale = box.querySelector(
       'input[name^="variable_sale_price["]'
     );

     if (!regular || !sale) {
       return null;
     }

     return { box, regular, sale };
   }

   async function openVariation(frame) {
     const doc = frame.contentDocument;

     if (
       !doc ||
       doc.location.origin !== location.origin
     ) {
       throw new Error(
         'Không truy cập được trang chỉnh sửa WordPress.'
       );
     }

     const type = doc.querySelector('#product-type')?.value;

     if (type && type !== 'variable') {
       throw new Error(
         'Sản phẩm không phải Variable Product.'
       );
     }

     const tab = await waitFor(() =>
       doc.querySelector(
         'li.variations_options a, ' +
         'a[href="#variable_product_options"]'
       )
     );

     tab.click();

     const fields = await waitFor(() =>
       getVariationFields(doc)
     );

     const jq = frame.contentWindow.jQuery;

     if (!jq) {
       throw new Error('WooCommerce chưa nạp jQuery.');
     }

     return { doc, jq, ...fields };
   }

   function editPrice(productId, trigger) {
     if (running) return;

     running = true;
     trigger.disabled = true;

     const overlay = document.createElement('div');

     overlay.className = 'shvp-overlay';

     overlay.innerHTML = `
       <div class="shvp-dialog"
            role="dialog"
            aria-modal="true">

         <h3>Sửa giá sản phẩm #${productId}</h3>

         <p class="shvp-status">
           Đang đọc giá từ WooCommerce...
         </p>

         <label for="shvp-regular">
           Giá thường (₫)
         </label>

         <input
           id="shvp-regular"
           type="text"
           inputmode="numeric"
           disabled
         >

         <label for="shvp-sale">
           Giá khuyến mãi – Giá bán thực tế (₫)
         </label>

         <input
           id="shvp-sale"
           type="text"
           inputmode="numeric"
           disabled
         >

         <p>
           Giá hiện tại được tự động điền sẵn.
           Chỉ cần sửa ô bạn muốn cập nhật.
         </p>

         <p class="shvp-error" role="alert"></p>

         <div class="shvp-actions">

           <button type="button" class="shvp-cancel">
             Đóng
           </button>

           <button
             type="button"
             class="shvp-save"
             disabled
           >
             Lưu giá
           </button>

         </div>
       </div>
     `;

     const frame = document.createElement('iframe');

     frame.className = 'shvp-frame';
     frame.title = 'WooCommerce variation editor';

     const editURL =
       '/wp-admin/post.php?post=' +
       encodeURIComponent(productId) +
       '&action=edit';

     document.body.append(overlay, frame);

     const regularInput = overlay.querySelector(
       '#shvp-regular'
     );

     const saleInput = overlay.querySelector(
       '#shvp-sale'
     );

     const saveButton = overlay.querySelector(
       '.shvp-save'
     );

     const closeButton = overlay.querySelector(
       '.shvp-cancel'
     );

     const status = overlay.querySelector(
       '.shvp-status'
     );

     const errorBox = overlay.querySelector(
       '.shvp-error'
     );

     let stage = 'loading';
     let original = null;
     let expected = null;
     let fields = null;
     let alive = true;
     let watchdog = null;

     function cleanup() {
       if (!alive || stage === 'saving') return;

       alive = false;
       clearTimeout(watchdog);

       overlay.remove();
       frame.remove();

       running = false;
       trigger.disabled = false;
     }

     function fail(message) {
       errorBox.textContent = message;

       status.textContent =
         'Chưa xác nhận được thao tác.';

       saveButton.disabled = true;
       closeButton.disabled = false;

       stage = 'failed';
     }

     closeButton.addEventListener('click', cleanup);

     frame.addEventListener('load', async () => {
       if (
         !alive ||
         !['loading', 'verifying'].includes(stage)
       ) return;

       const phase = stage;

       try {
         const loaded = await openVariation(frame);

         if (!alive || stage !== phase) return;

         const prices = {
           regular: parsePrice(loaded.regular.value),
           sale: parsePrice(loaded.sale.value)
         };

         if (phase === 'loading') {
           fields = loaded;
           original = prices;

           regularInput.value = prettyPrice(
             prices.regular
           );

           saleInput.value = prettyPrice(
             prices.sale
           );

           regularInput.disabled = false;
           saleInput.disabled = false;
           saveButton.disabled = false;

           stage = 'ready';

           status.textContent =
             'Đã tải giá hiện tại của biến thể.';

           saleInput.focus();
           saleInput.select();

           return;
         }

         if (phase === 'verifying') {
           clearTimeout(watchdog);

           const matched =
             prices.regular === expected.regular &&
             prices.sale === expected.sale;

           if (matched) {
             stage = 'confirmed';

             alert(
               'Đã lưu và xác nhận giá ' +
               'biến thể trên WooCommerce.'
             );

             location.reload();

           } else {
             fail(
               'Giá đọc lại chưa khớp. ' +
               'Hãy kiểm tra trực tiếp sản phẩm ' +
               'trước khi thao tác lại.'
             );
           }
         }

       } catch (error) {
         if (alive) fail(error.message);
       }
     });

     saveButton.addEventListener('click', async () => {
       if (stage !== 'ready') return;

       try {
         const regular = parsePrice(
           regularInput.value
         );

         const sale = parsePrice(
           saleInput.value
         );

         if (
           regular !== '' &&
           sale !== '' &&
           Number(sale) >= Number(regular)
         ) {
           throw new Error(
             'Giá khuyến mãi phải nhỏ hơn giá thường.'
           );
         }

         if (
           regular === original.regular &&
           sale === original.sale
         ) {
           status.textContent =
             'Không có thay đổi giá.';
           return;
         }

         if (
           parsePrice(fields.regular.value) !==
             original.regular ||
           parsePrice(fields.sale.value) !==
             original.sale
         ) {
           throw new Error(
             'Giá trong trang chỉnh sửa đã thay đổi.'
           );
         }

         expected = { regular, sale };
         stage = 'saving';

         saveButton.disabled = true;
         closeButton.disabled = true;

         errorBox.textContent = '';

         status.textContent =
           'Đang lưu giá qua WooCommerce...';

         // Chỉ thay đổi ô giá được chỉnh sửa.
         if (regular !== original.regular) {
           fields.regular.value = regular;

           fields.jq(fields.regular)
             .trigger('change');
         }

         if (sale !== original.sale) {
           fields.sale.value = sale;

           fields.jq(fields.sale)
             .trigger('change');
         }

         const nativeSave = fields.doc.querySelector(
           '#variable_product_options ' +
           '.save-variation-changes'
         );

         if (!nativeSave) {
           throw new Error(
             'Không tìm thấy nút Save changes ' +
             'của WooCommerce.'
           );
         }

         if (
           !fields.box.classList.contains(
             'variation-needs-update'
           )
         ) {
           throw new Error(
             'WooCommerce chưa nhận diện thay đổi giá.'
           );
         }

         const panel = fields.jq(
           '#woocommerce-product-data'
         );

         let settled = false;

         const onSaved = () => {
           if (settled || !alive) return;

           settled = true;

           panel.off(
             'woocommerce_variations_saved.shvp',
             onSaved
           );

           stage = 'verifying';

           status.textContent =
             'Đang đọc lại giá từ WooCommerce...';

           // Tải mới để kiểm tra giá thực sự lưu.
           frame.src =
             editURL +
             '&shvp_verify=' +
             Date.now();
         };

         panel.on(
           'woocommerce_variations_saved.shvp',
           onSaved
         );

         watchdog = setTimeout(() => {
           if (settled || !alive) return;

           settled = true;

           panel.off(
             'woocommerce_variations_saved.shvp',
             onSaved
           );

           fail(
             'Không nhận được xác nhận lưu từ WooCommerce. ' +
             'Hãy kiểm tra giá trong WordPress.'
           );

         }, 20000);

         nativeSave.click();

       } catch (error) {
         console.error(
           '[SoundHub Price Editor]',
           error
         );

         fail(error.message);
       }
     });

     frame.src = editURL;
   }

   function render() {
     document
       .querySelectorAll('#the-list tr[id^="post-"]')
       .forEach(row => {

         const id = row.id.match(
           /^post-(\d+)$/
         )?.[1];

         const priceCell = row.querySelector(
           'td.column-price'
         );

         if (
           !id ||
           !priceCell ||
           priceCell.querySelector('.shvp-button')
         ) return;

         const button = document.createElement(
           'button'
         );

         button.type = 'button';
         button.className = 'shvp-button';
         button.textContent = '✎ Sửa giá';

         button.addEventListener(
           'click',
           () => editPrice(id, button)
         );

         priceCell.appendChild(button);
       });
   }

   render();

   const list = document.querySelector('#the-list');

   if (list) {
     let scheduled = false;

     new MutationObserver(() => {
       if (scheduled) return;

       scheduled = true;

       requestAnimationFrame(() => {
         scheduled = false;
         render();
       });

     }).observe(list, {
       childList: true,
       subtree: false
     });
   }

   console.log(
     '[SoundHub] Variation Price Editor v3.0 ready'
   );
 })();
