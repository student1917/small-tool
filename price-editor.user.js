
 // ==UserScript==
 // @name         SoundHub - WooCommerce Quick Sale Price
 // @namespace    soundhub-tools
 // @version      1.1.0
 // @description  Chi sua gia khuyen mai, giu nguyen gia thuong
 // @match        https://soundhub.vn/wp-admin/edit.php*
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (function () {
   'use strict';

   const params = new URLSearchParams(location.search);
   if (params.get('post_type') !== 'product') return;

   let busy = false;
   const format = new Intl.NumberFormat('vi-VN');

   const css = `
     .sh-sale-open {
       display: block;
       margin-top: 5px !important;
       padding: 3px 9px !important;
       font-size: 11px !important;
       color: #2271b1 !important;
       border: 1px solid #b7d5e9 !important;
       border-radius: 5px !important;
       background: #f5fbff !important;
       cursor: pointer;
     }
     .sh-sale-overlay {
       position: fixed;
       inset: 0;
       z-index: 999998;
       display: grid;
       place-items: center;
       padding: 16px;
       background: #0a1729a8;
     }
     .sh-sale-dialog {
       width: min(440px, 100%);
       padding: 24px;
       border-radius: 14px;
       background: white;
       color: #1d2327;
       box-shadow: 0 20px 70px #0005;
       box-sizing: border-box;
     }
     .sh-sale-dialog * { box-sizing: border-box; }
     .sh-sale-dialog h3 {
       margin: 0 0 8px;
       font-size: 19px;
     }
     .sh-sale-dialog p {
       font-size: 12px;
       color: #646970;
       line-height: 1.6;
     }
     .sh-sale-dialog label {
       display: block;
       margin: 17px 0 7px;
       font-size: 12px;
       font-weight: 700;
     }
     .sh-sale-dialog input {
       width: 100%;
       max-width: none;
       padding: 10px 12px;
       min-height: 43px;
       border: 1px solid #8c8f94;
       border-radius: 7px;
       font-size: 16px;
     }
     .sh-sale-dialog input:disabled {
       background: #f0f2f4;
       color: #646970;
     }
     .sh-sale-error {
       color: #b32d2e !important;
       font-weight: 600;
     }
     .sh-sale-actions {
       display: flex;
       justify-content: flex-end;
       gap: 9px;
       margin-top: 22px;
     }
     .sh-sale-actions button {
       padding: 9px 16px;
       border-radius: 6px;
       border: 1px solid #8c8f94;
       background: white;
       cursor: pointer;
     }
     .sh-sale-actions .sh-save {
       background: #2271b1;
       border-color: #2271b1;
       color: white;
       font-weight: 700;
     }
     .sh-sale-actions button:disabled {
       opacity: .55;
       cursor: wait;
     }
     .sh-sale-hidden-editor {
       position: absolute !important;
       left: -100000px !important;
       width: 1px !important;
       height: 1px !important;
       overflow: hidden !important;
     }
     .sh-sale-toast {
       position: fixed;
       right: 20px;
       bottom: 20px;
       z-index: 999999;
       padding: 12px 18px;
       border-radius: 8px;
       background: #0b713c;
       color: white;
       box-shadow: 0 8px 28px #0004;
     }
   `;

   const style = document.createElement('style');
   style.textContent = css;
   document.head.appendChild(style);

   function numeric(raw, allowEmpty = false) {
     const text = String(raw ?? '').trim();

     if (allowEmpty && text === '') return '';

     const cleaned = text.replace(/[.,\s]/g, '');

     if (!/^\d+$/.test(cleaned)) {
       throw new Error(
         'Giá phải là số, ví dụ 19500000 hoặc 19.500.000.'
       );
     }

     const value = Number(cleaned);

     if (!Number.isSafeInteger(value) || value < 0) {
       throw new Error('Giá không hợp lệ.');
     }

     return String(value);
   }

   function displayPrice(raw) {
     return raw === '' ? '' : format.format(Number(raw));
   }

   function notify(message) {
     document.querySelector('.sh-sale-toast')?.remove();

     const el = document.createElement('div');
     el.className = 'sh-sale-toast';
     el.textContent = message;
     document.body.appendChild(el);

     setTimeout(() => el.remove(), 3500);
   }

   function waitForSave(id, oldRow) {
     return new Promise((resolve, reject) => {
       const list = document.querySelector('#the-list');

       if (!list) {
         reject(new Error('Không tìm thấy danh sách sản phẩm.'));
         return;
       }

       let finished = false;
       const observer = new MutationObserver(check);

       const timeout = setTimeout(() => {
         finish(new Error(
           'Chưa xác nhận được lưu giá. ' +
           'Hãy tải lại trang để kiểm tra.'
         ));
       }, 20000);

       function finish(error, row) {
         if (finished) return;

         finished = true;
         clearTimeout(timeout);
         observer.disconnect();

         if (error) reject(error);
         else resolve(row);
       }

       function check() {
         const current = document.getElementById('post-' + id);

         if (current && current !== oldRow && current.isConnected) {
           finish(null, current);
         }
       }

       observer.observe(list, {
         childList: true,
         subtree: true
       });

       check();
     });
   }

   function editSale(id, trigger) {
     if (busy) return;

     const row = document.getElementById('post-' + id);
     const quickEditLink = row?.querySelector('.editinline');
     const wcData = document.getElementById(
       'woocommerce_inline_' + id
     );

     if (!row || !quickEditLink || !wcData) {
       alert(
         'Không đọc được dữ liệu WooCommerce. ' +
         'Chưa thay đổi giá.'
       );
       return;
     }

     const type = wcData.querySelector('.product_type')
       ?.textContent.trim();

     if (type !== 'simple') {
       alert('Chỉ hỗ trợ sản phẩm Simple Product.');
       return;
     }

     let oldRegular, oldSale;

     try {
       const regularNode = wcData.querySelector('.regular_price');
       const saleNode = wcData.querySelector('.sale_price');

       if (!regularNode || !saleNode) {
         throw new Error('Không tìm thấy dữ liệu giá gốc.');
       }

       oldRegular = numeric(regularNode.textContent);
       oldSale = numeric(saleNode.textContent, true);

       if (Number(oldRegular) <= 0) {
         throw new Error('Giá thường chưa hợp lệ.');
       }
     } catch (err) {
       alert(err.message + ' Chưa thay đổi giá.');
       return;
     }

     busy = true;
     trigger.disabled = true;

     let editor;

     try {
       // QUAN TRONG:
       // Click Quick Edit that thay vi goi inlineEditPost.edit().
       // WooCommerce se tu nap gia va cac truong hien tai.
       quickEditLink.click();

       editor = document.getElementById('edit-' + id);

       const regularField = editor?.querySelector(
         'input[name="_regular_price"]'
       );

       const saleField = editor?.querySelector(
         'input[name="_sale_price"]'
       );

       if (!editor || !regularField || !saleField) {
         throw new Error('Không mở được Quick Edit WooCommerce.');
       }

       // Khong luu neu WooCommerce khong tu dien dung gia.
       // Trach ghi de gia thuong va cac du lieu khac.
       if (
         numeric(regularField.value) !== oldRegular ||
         numeric(saleField.value, true) !== oldSale
       ) {
         throw new Error(
           'WooCommerce chưa tải đúng giá hiện tại. ' +
           'Hãy kiểm tra Quick Edit hoặc tải lại trang.'
         );
       }

       editor.classList.add('sh-sale-hidden-editor');

       const overlay = document.createElement('div');
       overlay.className = 'sh-sale-overlay';

       overlay.innerHTML = `
         <div class="sh-sale-dialog" role="dialog"
              aria-modal="true" aria-label="Sửa giá khuyến mãi">

           <h3>Chỉnh giá khuyến mãi</h3>

           <p>
             Sản phẩm #${id}<br>
             Chỉ thay đổi giá khuyến mãi.
             Giá thường được giữ nguyên.
           </p>

           <label for="sh-regular">Giá thường hiện tại</label>
           <input id="sh-regular" disabled>

           <label for="sh-discount">Giá khuyến mãi</label>
           <input id="sh-discount"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  placeholder="Nhập giá khuyến mãi mới">

           <p>
             Nhập 19500000 hoặc 19.500.000.
             Để xóa giá khuyến mãi, dùng nút
             Xóa giá khuyến mãi bên dưới.
           </p>

           <p class="sh-sale-error" role="alert"></p>

           <div class="sh-sale-actions">
             <button type="button" class="sh-cancel">Hủy</button>
             <button type="button" class="sh-clear">Xóa giá KM</button>
             <button type="button" class="sh-save">Lưu giá</button>
           </div>
         </div>
       `;

       document.body.appendChild(overlay);

       const regularDisplay = overlay.querySelector('#sh-regular');
       const saleInput = overlay.querySelector('#sh-discount');
       const error = overlay.querySelector('.sh-sale-error');
       const saveBtn = overlay.querySelector('.sh-save');
       const clearBtn = overlay.querySelector('.sh-clear');
       const cancelBtn = overlay.querySelector('.sh-cancel');

       regularDisplay.value = displayPrice(oldRegular);
       saleInput.value = displayPrice(oldSale);

       saleInput.focus();
       saleInput.select();

       let saving = false;

       function cleanup(revert = true) {
         document.removeEventListener('keydown', onKey);
         overlay.remove();

         if (editor.isConnected) {
           editor.classList.remove('sh-sale-hidden-editor');
         }

         if (revert && window.inlineEditPost?.revert) {
           window.inlineEditPost.revert();
         }

         busy = false;
         trigger.disabled = false;
       }

       function cancel() {
         if (!saving) cleanup();
       }

       function onKey(event) {
         if (event.key === 'Escape') cancel();
       }

       cancelBtn.addEventListener('click', cancel);

       overlay.addEventListener('mousedown', event => {
         if (event.target === overlay) cancel();
       });

       document.addEventListener('keydown', onKey);

       async function saveSale(clear = false) {
         if (saving) return;

         try {
           const newSale = clear
             ? ''
             : numeric(saleInput.value);

           if (
             newSale !== '' &&
             Number(newSale) >= Number(oldRegular)
           ) {
             throw new Error(
               'Giá khuyến mãi phải nhỏ hơn giá thường.'
             );
           }

           if (newSale === oldSale) {
             cleanup();
             return;
           }

           // Kiem tra gia thuong lan nua truoc khi luu.
           if (numeric(regularField.value) !== oldRegular) {
             throw new Error(
               'Giá thường đã bị thay đổi ngoài ý muốn. ' +
               'Đã hủy thao tác.'
             );
           }

           const nativeSave = editor.querySelector(
             'button.save, .inline-edit-save .save'
           );

           if (!nativeSave) {
             throw new Error('Không tìm thấy nút Lưu WordPress.');
           }

           error.textContent = '';
           saving = true;

           for (const btn of [saveBtn, clearBtn, cancelBtn]) {
             btn.disabled = true;
           }

           // Chi gan gia khuyen mai.
           saleField.value = newSale;

           saleField.dispatchEvent(
             new Event('change', { bubbles: true })
           );

           const wait = waitForSave(id, row);

           nativeSave.click();
           await wait;

           cleanup(false);

           notify(
             'Đã gửi lưu giá khuyến mãi. ' +
             'Hãy kiểm tra giá mới trên danh sách.'
           );

         } catch (err) {
           console.error('[SoundHub Sale Price]', err);

           if (!editor.isConnected) {
             cleanup(false);
             alert(
               'Chưa xác nhận được kết quả lưu. ' +
               'Hãy tải lại trang để kiểm tra giá.'
             );
             return;
           }

           error.textContent = err.message;
           saving = false;

           for (const btn of [saveBtn, clearBtn, cancelBtn]) {
             btn.disabled = false;
           }
         }
       }

       saveBtn.addEventListener('click', () => saveSale(false));

       clearBtn.addEventListener('click', () => {
         if (confirm('Xóa giá khuyến mãi của sản phẩm này?')) {
           saveSale(true);
         }
       });

       saleInput.addEventListener('keydown', event => {
         if (event.key === 'Enter') {
           event.preventDefault();
           saveSale(false);
         }
       });

     } catch (err) {
       console.error('[SoundHub Sale Price]', err);

       if (editor?.isConnected) {
         editor.classList.remove('sh-sale-hidden-editor');
       }

       try {
         window.inlineEditPost?.revert();
       } catch {}

       busy = false;
       trigger.disabled = false;

       alert(err.message || 'Không thể mở bảng chỉnh giá.');
     }
   }

   function render() {
     const list = document.querySelector('#the-list');
     if (!list) return;

     list.querySelectorAll('tr[id^="post-"]').forEach(row => {
       const id = row.id.match(/^post-(\d+)$/)?.[1];
       const cell = row.querySelector('td.column-price');

       if (!id || !cell || cell.querySelector('.sh-sale-open')) {
         return;
       }

       const button = document.createElement('button');
       button.type = 'button';
       button.className = 'sh-sale-open';
       button.textContent = '✎ Sửa giá KM';

       button.addEventListener('click', () => editSale(id, button));

       cell.appendChild(button);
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

   console.log('[SoundHub] Quick Sale Price Editor v1.1 ready');
 })();
