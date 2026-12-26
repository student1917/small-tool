
 // ==UserScript==
 // @name         SoundHub - WooCommerce Quick Price Editor
 // @namespace    soundhub-tools
 // @version      1.0.0
 // @description  Sua gia ngay trong danh sach san pham WooCommerce
 // @match        https://soundhub.vn/wp-admin/edit.php*
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (function () {
   'use strict';

   const params = new URLSearchParams(location.search);
   if (params.get('post_type') !== 'product') return;

   const STYLE = `
     .sh-price-btn {
       margin-top: 5px !important;
       padding: 2px 7px !important;
       min-height: 23px !important;
       font-size: 11px !important;
       line-height: 18px !important;
       border-radius: 5px !important;
       color: #2271b1 !important;
       border: 1px solid #b7d5e9 !important;
       background: #f5fbff !important;
       cursor: pointer !important;
     }

     .sh-price-btn:hover {
       background: #e7f4ff !important;
       border-color: #2271b1 !important;
     }

     .sh-price-btn:disabled {
       opacity: .55;
       cursor: wait !important;
     }

     .sh-price-modal-bg {
       position: fixed;
       inset: 0;
       z-index: 999998;
       background: rgba(11,24,39,.43);
       display: flex;
       align-items: center;
       justify-content: center;
       padding: 18px;
     }

     .sh-price-modal {
       width: min(440px,100%);
       box-sizing: border-box;
       padding: 22px;
       background: #fff;
       border-radius: 12px;
       box-shadow: 0 20px 80px #0004;
       color: #1d2327;
     }

     .sh-price-modal * {
       box-sizing: border-box;
     }

     .sh-price-modal h3 {
       margin: 0 0 8px;
       font-size: 18px;
       line-height: 1.4;
     }

     .sh-price-modal .sh-desc {
       font-size: 12px;
       color: #646970;
       margin-bottom: 18px;
       line-height: 1.5;
     }

     .sh-price-modal label {
       display: block;
       margin: 12px 0 5px;
       font-size: 13px;
       font-weight: 600;
     }

     .sh-price-modal input {
       width: 100%;
       max-width: none;
       min-height: 40px;
       padding: 7px 10px;
       font-size: 15px;
       border-radius: 6px;
       border: 1px solid #8c8f94;
     }

     .sh-price-modal .sh-price-note {
       margin: 11px 0 0;
       color: #646970;
       font-size: 12px;
       line-height: 1.5;
     }

     .sh-price-modal .sh-price-error {
       margin: 10px 0 0;
       color: #b32d2e;
       font-weight: 600;
       font-size: 12px;
     }

     .sh-price-actions {
       display: flex;
       gap: 8px;
       justify-content: flex-end;
       margin-top: 20px;
     }

     .sh-price-actions button {
       padding: 9px 15px;
       border: 1px solid #8c8f94;
       border-radius: 6px;
       background: #fff;
       cursor: pointer;
     }

     .sh-price-actions .sh-price-save {
       background: #2271b1;
       border-color: #2271b1;
       color: #fff;
       font-weight: 600;
     }

     .sh-price-actions button:disabled {
       opacity: .6;
       cursor: wait;
     }

     tr.sh-price-native-hidden {
       position: absolute !important;
       left: -100000px !important;
       top: auto !important;
       width: 1px !important;
       height: 1px !important;
       overflow: hidden !important;
     }

     .sh-price-toast {
       position: fixed;
       bottom: 22px;
       right: 22px;
       z-index: 999999;
       background: #0b6b3a;
       color: white;
       border-radius: 8px;
       padding: 12px 16px;
       box-shadow: 0 8px 25px #0003;
       max-width: 340px;
       font-size: 13px;
     }
   `;

   const style = document.createElement('style');
   style.textContent = STYLE;
   document.head.appendChild(style);

   let active = false;
   const numberFormat = new Intl.NumberFormat('vi-VN');

   function parsePrice(text, allowBlank) {
     const cleaned = String(text)
       .trim()
       .replace(/[.\s,]/g, '');

     if (!cleaned && allowBlank) return '';

     if (!/^\d+$/.test(cleaned)) {
       throw new Error(
         'Giá phải là số nguyên VND, ví dụ 20500000 hoặc 20.500.000.'
       );
     }

     const value = Number(cleaned);

     if (!Number.isSafeInteger(value) || value < 0) {
       throw new Error('Giá không hợp lệ.');
     }

     return String(value);
   }

   function prettyPrice(raw) {
     const n = Number(raw);

     return raw !== '' && Number.isFinite(n)
       ? numberFormat.format(n)
       : '';
   }

   function toast(message) {
     document.querySelector('.sh-price-toast')?.remove();

     const el = document.createElement('div');
     el.className = 'sh-price-toast';
     el.textContent = message;

     document.body.appendChild(el);

     setTimeout(() => el.remove(), 3500);
   }

   function waitForRowReplacement(id, originalRow, ms = 20000) {
     return new Promise((resolve, reject) => {
       const tbody = document.querySelector('#the-list');

       if (!tbody) {
         reject(new Error('Không tìm thấy bảng sản phẩm.'));
         return;
       }

       let done = false;

       const observer = new MutationObserver(check);

       const timer = setTimeout(() => {
         finish(
           new Error(
             'Không xác nhận được WooCommerce đã lưu. ' +
             'Hãy tải lại danh sách để kiểm tra giá.'
           )
         );
       }, ms);

       function finish(error, result) {
         if (done) return;

         done = true;
         clearTimeout(timer);
         observer.disconnect();

         if (error) reject(error);
         else resolve(result);
       }

       function check() {
         const row = document.getElementById('post-' + id);

         if (
           row &&
           row !== originalRow &&
           row.isConnected
         ) {
           finish(null, row);
         }
       }

       observer.observe(tbody, {
         childList: true,
         subtree: true
       });

       check();
     });
   }

   function openEditor(button, productId) {
     if (active) return;

     const row = document.getElementById('post-' + productId);

     if (
       !row ||
       typeof window.inlineEditPost?.edit !== 'function'
     ) {
       alert('WordPress Quick Edit không khả dụng.');
       return;
     }

     if (
       /\b(product-type-variable|product-type-grouped|product-type-external)\b/
         .test(row.className)
     ) {
       alert(
         'Công cụ chỉ hỗ trợ Simple Product. ' +
         'Sản phẩm biến thể cần chỉnh riêng từng Variation.'
       );
       return;
     }

     active = true;
     button.disabled = true;

     try {
       inlineEditPost.edit(productId);

       const editor = document.getElementById(
         'edit-' + productId
       );

       const regular = editor?.querySelector(
         'input[name="_regular_price"]'
       );

       const sale = editor?.querySelector(
         'input[name="_sale_price"]'
       );

       if (!editor || !regular || !sale) {
         throw new Error(
           'Không đọc được ô giá WooCommerce Quick Edit.'
         );
       }

       editor.classList.add('sh-price-native-hidden');

       const overlay = document.createElement('div');
       overlay.className = 'sh-price-modal-bg';

       overlay.innerHTML = `
         <div class="sh-price-modal"
              role="dialog"
              aria-modal="true">

           <h3>Sửa giá sản phẩm #${productId}</h3>

           <div class="sh-desc">
             Lưu bằng WooCommerce Quick Edit
             mà không mở trang chi tiết.
           </div>

           <label for="sh-regular">
             Giá thường (VNĐ)
           </label>

           <input
             id="sh-regular"
             inputmode="numeric"
             autocomplete="off"
             placeholder="Ví dụ: 20.500.000"
           >

           <label for="sh-sale">
             Giá khuyến mãi (VNĐ)
           </label>

           <input
             id="sh-sale"
             inputmode="numeric"
             autocomplete="off"
             placeholder="Để trống nếu không giảm giá"
           >

           <div class="sh-price-note">
             Nhập 20500000 hoặc 20.500.000.
             Giá khuyến mãi phải nhỏ hơn giá thường.
             Lịch sale đang thiết lập được giữ nguyên.
           </div>

           <div class="sh-price-error"
                role="alert"></div>

           <div class="sh-price-actions">
             <button type="button"
                     class="sh-price-cancel">
               Hủy
             </button>

             <button type="button"
                     class="sh-price-save">
               Lưu giá
             </button>
           </div>
         </div>
       `;

       document.body.appendChild(overlay);

       const regularInput = overlay.querySelector('#sh-regular');
       const saleInput = overlay.querySelector('#sh-sale');
       const errorNode = overlay.querySelector('.sh-price-error');
       const saveBtn = overlay.querySelector('.sh-price-save');
       const cancelBtn = overlay.querySelector('.sh-price-cancel');

       regularInput.value = prettyPrice(regular.value);
       saleInput.value = prettyPrice(sale.value);

       regularInput.focus();
       regularInput.select();

       let savingStarted = false;

       function cleanup(revert = true) {
         document.removeEventListener('keydown', onKey);
         overlay.remove();

         if (editor.isConnected) {
           editor.classList.remove('sh-price-native-hidden');
         }

         if (revert && window.inlineEditPost?.revert) {
           try {
             inlineEditPost.revert();
           } catch (err) {
             console.warn('[SoundHub Price]', err);
           }
         }

         active = false;
         button.disabled = false;
       }

       function cancel() {
         if (savingStarted) return;
         cleanup();
       }

       function onKey(event) {
         if (event.key === 'Escape') cancel();
       }

       cancelBtn.addEventListener('click', cancel);

       overlay.addEventListener('mousedown', event => {
         if (event.target === overlay) cancel();
       });

       document.addEventListener('keydown', onKey);

       async function save() {
         if (savingStarted) return;

         try {
           const newRegular = parsePrice(
             regularInput.value,
             false
           );

           const newSale = parsePrice(
             saleInput.value,
             true
           );

           if (
             newSale !== '' &&
             Number(newSale) >= Number(newRegular)
           ) {
             throw new Error(
               'Giá khuyến mãi phải nhỏ hơn giá thường.'
             );
           }

           const oldRegular = parsePrice(
             regular.value || '0',
             false
           );

           const oldSale = parsePrice(
             sale.value,
             true
           );

           if (
             newRegular === oldRegular &&
             newSale === oldSale
           ) {
             cleanup();
             return;
           }

           errorNode.textContent = '';
           savingStarted = true;
           saveBtn.disabled = true;
           cancelBtn.disabled = true;

           regular.value = newRegular;
           sale.value = newSale;

           for (const input of [regular, sale]) {
             input.dispatchEvent(
               new Event('change', { bubbles: true })
             );
           }

           const nativeSave = editor.querySelector(
             'button.save, .inline-edit-save .save'
           );

           if (!nativeSave) {
             throw new Error(
               'Không tìm thấy nút Lưu của WordPress.'
             );
           }

           const saving = waitForRowReplacement(
             productId,
             row
           );

           nativeSave.click();

           await saving;

           cleanup(false);

           toast(
             'WooCommerce đã cập nhật dòng sản phẩm. ' +
             'Hãy kiểm tra giá hiển thị.'
           );

         } catch (err) {
           console.error('[SoundHub Price]', err);

           errorNode.textContent =
             err.message || 'Không thể lưu giá.';

           savingStarted = false;
           saveBtn.disabled = false;
           cancelBtn.disabled = false;

           if (!editor.isConnected) {
             cleanup(false);

             alert(
               'Chưa xác nhận được giá sau khi lưu. ' +
               'Hãy tải lại trang để kiểm tra.'
             );
           }
         }
       }

       saveBtn.addEventListener('click', save);

       for (const field of [regularInput, saleInput]) {
         field.addEventListener('keydown', event => {
           if (event.key === 'Enter') {
             event.preventDefault();
             save();
           }
         });
       }

     } catch (err) {
       console.error('[SoundHub Price]', err);

       button.disabled = false;
       active = false;

       try {
         inlineEditPost.revert();
       } catch {}

       alert(
         err.message || 'Không mở được bảng sửa giá.'
       );
     }
   }

   function render() {
     const tbody = document.querySelector('#the-list');
     if (!tbody) return;

     tbody.querySelectorAll('tr[id^="post-"]')
       .forEach(row => {
         const id = row.id.match(/^post-(\d+)$/)?.[1];
         const cell = row.querySelector('td.column-price');

         if (
           !id ||
           !cell ||
           cell.querySelector('.sh-price-btn')
         ) return;

         const button = document.createElement('button');

         button.type = 'button';
         button.className = 'sh-price-btn';
         button.textContent = '✎ Sửa giá';

         button.addEventListener('click', () => {
           openEditor(button, id);
         });

         cell.appendChild(document.createElement('br'));
         cell.appendChild(button);
       });
   }

   render();

   const tbody = document.querySelector('#the-list');

   if (tbody) {
     let scheduled = false;

     new MutationObserver(() => {
       if (scheduled) return;

       scheduled = true;

       requestAnimationFrame(() => {
         scheduled = false;
         render();
       });

     }).observe(tbody, {
       childList: true,
       subtree: false
     });
   }

   console.log(
     '[SoundHub] Woo Quick Price Editor ready'
   );
 })();
