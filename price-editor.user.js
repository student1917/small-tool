
 // ==UserScript==
 // @name         SoundHub - WooCommerce Price Editor
 // @namespace    soundhub-tools
 // @version      1.3.0
 // @description  Sua nhanh gia thuong va gia khuyen mai
 // @match        https://soundhub.vn/wp-admin/edit.php*
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (() => {
   'use strict';

   const query = new URLSearchParams(location.search);
   if (query.get('post_type') !== 'product') return;

   const fmt = new Intl.NumberFormat('vi-VN');
   let busy = false;

   const css = document.createElement('style');
   css.textContent = `
     .shpe-trigger {
       display:block;
       margin-top:6px!important;
       padding:3px 9px!important;
       color:#2271b1!important;
       background:#eef7ff!important;
       border:1px solid #a9cce4!important;
       border-radius:5px!important;
       font-size:11px!important;
       cursor:pointer;
     }
     .shpe-overlay {
       position:fixed;inset:0;z-index:999999;
       background:#071528aa;
       display:grid;place-items:center;padding:16px;
     }
     .shpe-box {
       box-sizing:border-box;
       width:min(450px,100%);
       padding:24px;
       background:white;color:#1d2327;
       border-radius:13px;
       box-shadow:0 20px 80px #0005;
     }
     .shpe-box * {box-sizing:border-box}
     .shpe-box h3 {margin:0 0 8px;font-size:20px}
     .shpe-box p {font-size:12px;color:#646970;line-height:1.6}
     .shpe-box label {
       display:block;margin:17px 0 6px;font-weight:600;
     }
     .shpe-box input {
       width:100%;max-width:none;
       min-height:43px;padding:9px 12px;
       font-size:16px;border:1px solid #8c8f94;
       border-radius:7px;
     }
     .shpe-error {
       min-height:18px;margin-top:12px;
       color:#b32d2e!important;font-weight:600;
     }
     .shpe-actions {
       display:flex;justify-content:flex-end;
       gap:9px;margin-top:18px;
     }
     .shpe-actions button {
       padding:9px 16px;
       border-radius:6px;border:1px solid #8c8f94;
       cursor:pointer;background:white;
     }
     .shpe-actions .shpe-save {
       color:white;background:#2271b1;border-color:#2271b1;
       font-weight:700;
     }
     .shpe-actions button:disabled {opacity:.5}
     .shpe-hide {
       position:absolute!important;
       left:-100000px!important;
       width:1px!important;
       height:1px!important;
       overflow:hidden!important;
     }
   `;
   document.head.appendChild(css);

   function parsePrice(input) {
     const s = String(input ?? '').trim();
     if (!s) return '';

     const clean = s.replace(/[.,\s]/g, '');

     if (!/^\d+$/.test(clean)) {
       throw Error('Giá phải là số nguyên VNĐ.');
     }

     const n = Number(clean);
     if (!Number.isSafeInteger(n) || n < 0) {
       throw Error('Giá không hợp lệ.');
     }

     return String(n);
   }

   function pretty(value) {
     return value === '' ? '' : fmt.format(Number(value));
   }

   function readPrices(id) {
     const node = document.getElementById(
       'woocommerce_inline_' + id
     );

     if (!node) {
       throw Error('Không tìm thấy dữ liệu WooCommerce.');
     }

     const regular = node.querySelector('.regular_price');
     const sale = node.querySelector('.sale_price');

     if (!regular || !sale) {
       throw Error('Không tìm thấy hai trường giá hiện tại.');
     }

     return {
       regular: parsePrice(regular.textContent),
       sale: parsePrice(sale.textContent)
     };
   }

   function waitForRow(id, previousRow) {
     return new Promise((resolve, reject) => {
       const list = document.querySelector('#the-list');

       if (!list) {
         reject(Error('Không tìm thấy bảng sản phẩm.'));
         return;
       }

       let finished = false;

       const observer = new MutationObserver(check);

       const timer = setTimeout(() => {
         done(Error(
           'Chưa xác nhận được phản hồi lưu. ' +
           'Hãy tải lại trang để kiểm tra.'
         ));
       }, 20000);

       function done(error) {
         if (finished) return;
         finished = true;
         observer.disconnect();
         clearTimeout(timer);
         if (error) reject(error);
         else resolve();
       }

       function check() {
         const current = document.getElementById('post-' + id);

         if (current && current !== previousRow) {
           done();
         }
       }

       observer.observe(list, {
         childList:true,
         subtree:true
       });

       check();
     });
   }

   function openEditor(id, trigger) {
     if (busy) return;

     const row = document.getElementById('post-' + id);
     const quickEdit = row?.querySelector('.editinline');

     if (!row || !quickEdit) {
       alert('Không tìm thấy chức năng Sửa nhanh.');
       return;
     }

     const inline = document.getElementById(
       'woocommerce_inline_' + id
     );

     // Chỉ chặn những loại chắc chắn không thể cập nhật
     // bằng một cặp giá chung của Quick Edit.
     const typeText = inline?.querySelector('.product_type')
       ?.textContent.trim().toLowerCase() || '';

     const className = row.className.toLowerCase();

     const variable =
       className.includes('product-type-variable') ||
       typeText === 'variable';

     if (variable) {
       alert(
         'Sản phẩm này có biến thể và có thể có ' +
         'giá khác nhau cho từng biến thể.\n\n' +
         'Hãy mở Sửa sản phẩm → Biến thể để đổi đúng giá.'
       );
       return;
     }

     if (
       ['grouped', 'external'].includes(typeText) ||
       /product-type-(grouped|external)/.test(className)
     ) {
       alert(
         'Loại sản phẩm này cần chỉnh giá trong ' +
         'trang chi tiết để tránh cập nhật sai.'
       );
       return;
     }

     let original;

     try {
       original = readPrices(id);
     } catch (error) {
       alert(error.message);
       return;
     }

     busy = true;
     trigger.disabled = true;

     let editor = null;
     let overlay = null;
     let saving = false;

     function close(revert = true) {
       overlay?.remove();
       editor?.classList.remove('shpe-hide');

       if (revert) {
         try {
           window.inlineEditPost?.revert();
         } catch (e) {
           console.warn('[SoundHub Price]', e);
         }
       }

       busy = false;
       trigger.disabled = false;
     }

     try {
       // Dùng Quick Edit thật của WordPress.
       quickEdit.click();

       editor = document.getElementById('edit-' + id);

       const regField = editor?.querySelector(
         'input[name="_regular_price"]'
       );
       const saleField = editor?.querySelector(
         'input[name="_sale_price"]'
       );
       const nativeSave = editor?.querySelector(
         'button.save, .inline-edit-save .save'
       );

       if (!editor || !regField || !saleField || !nativeSave) {
         throw Error(
           'Quick Edit không cung cấp đầy đủ trường giá.'
         );
       }

       if (
         regField.disabled ||
         saleField.disabled
       ) {
         throw Error(
           'WooCommerce không cho phép sửa giá của ' +
           'sản phẩm này bằng Quick Edit.'
         );
       }

       // Ưu tiên dữ liệu gốc của WooCommerce.
       // Trường nào chưa được Quick Edit điền,
       // khôi phục từ dữ liệu gốc để tránh xóa nhầm.
       regField.value = original.regular;
       saleField.value = original.sale;

       editor.classList.add('shpe-hide');

       overlay = document.createElement('div');
       overlay.className = 'shpe-overlay';

       overlay.innerHTML = `
         <div class="shpe-box" role="dialog" aria-modal="true">
           <h3>Sửa giá sản phẩm #${id}</h3>
           <p>
             Giá hiện tại được lấy từ WooCommerce.
             Bạn chỉ cần sửa ô muốn cập nhật.
           </p>

           <label for="shpe-regular">Giá thường</label>
           <input id="shpe-regular" type="text"
                  inputmode="numeric" autocomplete="off">

           <label for="shpe-sale">Giá khuyến mãi</label>
           <input id="shpe-sale" type="text"
                  inputmode="numeric" autocomplete="off">

           <p>
             Có thể nhập 32300000 hoặc 32.300.000.
             Ô không chỉnh sửa sẽ giữ nguyên.
           </p>

           <p class="shpe-error" role="alert"></p>

           <div class="shpe-actions">
             <button type="button" class="shpe-cancel">Hủy</button>
             <button type="button" class="shpe-save">Lưu giá</button>
           </div>
         </div>
       `;

       document.body.appendChild(overlay);

       const regInput = overlay.querySelector('#shpe-regular');
       const saleInput = overlay.querySelector('#shpe-sale');
       const errorBox = overlay.querySelector('.shpe-error');
       const saveButton = overlay.querySelector('.shpe-save');
       const cancelButton = overlay.querySelector('.shpe-cancel');

       regInput.value = pretty(original.regular);
       saleInput.value = pretty(original.sale);

       saleInput.focus();
       saleInput.select();

       cancelButton.onclick = () => {
         if (!saving) close();
       };

       overlay.addEventListener('mousedown', event => {
         if (event.target === overlay && !saving) close();
       });

       async function save() {
         if (saving) return;

         try {
           const nextRegular = parsePrice(regInput.value);
           const nextSale = parsePrice(saleInput.value);

           if (
             nextRegular !== '' &&
             nextSale !== '' &&
             Number(nextSale) >= Number(nextRegular)
           ) {
             throw Error(
               'Giá khuyến mãi phải nhỏ hơn giá thường.'
             );
           }

           if (
             nextRegular === original.regular &&
             nextSale === original.sale
           ) {
             close();
             return;
           }

           saving = true;
           errorBox.textContent = '';
           saveButton.disabled = true;
           cancelButton.disabled = true;

           // Giữ nguyên giá nào không được sửa.
           regField.value = nextRegular;
           saleField.value = nextSale;

           regField.dispatchEvent(
             new Event('change', { bubbles:true })
           );
           saleField.dispatchEvent(
             new Event('change', { bubbles:true })
           );

           const wait = waitForRow(id, row);
           nativeSave.click();
           await wait;

           close(false);

           alert(
             'WordPress đã cập nhật dòng sản phẩm.\n' +
             'Vui lòng tải lại trang để xác nhận ' +
             'giá mới đã được lưu đúng.'
           );

         } catch (error) {
           console.error('[SoundHub Price]', error);

           if (!editor.isConnected) {
             close(false);
             alert(
               'Chưa xác nhận được kết quả lưu. ' +
               'Hãy tải lại trang kiểm tra trước khi thử tiếp.'
             );
             return;
           }

           saving = false;
           saveButton.disabled = false;
           cancelButton.disabled = false;
           errorBox.textContent = error.message;
         }
       }

       saveButton.onclick = save;

       [regInput, saleInput].forEach(input => {
         input.addEventListener('keydown', event => {
           if (event.key === 'Enter') {
             event.preventDefault();
             save();
           }
         });
       });

     } catch (error) {
       close();
       alert(error.message);
     }
   }

   function render() {
     const list = document.querySelector('#the-list');
     if (!list) return;

     list.querySelectorAll('tr[id^="post-"]').forEach(row => {
       const id = row.id.match(/^post-(\d+)$/)?.[1];
       const cell = row.querySelector('td.column-price');

       if (!id || !cell || cell.querySelector('.shpe-trigger')) {
         return;
       }

       const button = document.createElement('button');
       button.type = 'button';
       button.className = 'shpe-trigger';
       button.textContent = '✎ Sửa giá';

       button.onclick = () => openEditor(id, button);

       cell.appendChild(button);
     });
   }

   render();

   const list = document.querySelector('#the-list');

   if (list) {
     let pending = false;

     new MutationObserver(() => {
       if (pending) return;
       pending = true;

       requestAnimationFrame(() => {
         pending = false;
         render();
       });
     }).observe(list, {
       childList:true,
       subtree:false
     });
   }

   console.log('[SoundHub] Price Editor v1.3 ready');
 })();
