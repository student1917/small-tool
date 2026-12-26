
 // ==UserScript==
 // @name         SoundHub - WooCommerce Quick Price Editor
 // @namespace    soundhub-tools
 // @version      1.2.0
 // @description  Chinh gia thuong va gia khuyen mai ngay tai danh sach san pham
 // @match        https://soundhub.vn/wp-admin/edit.php*
 // @grant        none
 // @run-at       document-idle
 // ==/UserScript==

 (function () {
   'use strict';

   const params = new URLSearchParams(location.search);
   if (params.get('post_type') !== 'product') return;

   let busy = false;
   const formatter = new Intl.NumberFormat('vi-VN');

   const style = document.createElement('style');
   style.textContent = `
     .sh-price-button {
       display: block;
       margin-top: 6px !important;
       padding: 3px 9px !important;
       min-height: 26px !important;
       border: 1px solid #b4cfdf !important;
       border-radius: 6px !important;
       background: #eff8ff !important;
       color: #2271b1 !important;
       font-size: 11px !important;
       font-weight: 600 !important;
       cursor: pointer;
     }

     .sh-price-button:hover {
       background: #dcefff !important;
     }

     .sh-price-overlay {
       position: fixed;
       inset: 0;
       z-index: 999998;
       display: grid;
       place-items: center;
       padding: 15px;
       background: #081829a8;
     }

     .sh-price-box {
       width: min(460px, 100%);
       padding: 25px;
       border-radius: 14px;
       background: #fff;
       color: #1d2327;
       box-shadow: 0 25px 80px #0005;
       box-sizing: border-box;
     }

     .sh-price-box * {
       box-sizing: border-box;
     }

     .sh-price-box h3 {
       margin: 0 0 6px;
       font-size: 20px;
       line-height: 1.4;
     }

     .sh-price-desc {
       margin: 0 0 18px;
       font-size: 12px;
       line-height: 1.6;
       color: #646970;
     }

     .sh-price-box label {
       display: block;
       margin: 16px 0 7px;
       font-size: 13px;
       font-weight: 700;
     }

     .sh-price-box input {
       width: 100%;
       max-width: none;
       min-height: 44px;
       padding: 9px 12px;
       border: 1px solid #8c8f94;
       border-radius: 7px;
       font-size: 16px;
       color: #1d2327;
       background: #fff;
     }

     .sh-price-box input:focus {
       border-color: #2271b1;
       box-shadow: 0 0 0 2px #2271b122;
       outline: none;
     }

     .sh-price-hint {
       margin-top: 12px;
       font-size: 12px;
       line-height: 1.6;
       color: #646970;
     }

     .sh-price-error {
       margin-top: 12px;
       font-size: 12px;
       font-weight: 600;
       color: #b32d2e;
     }

     .sh-price-actions {
       display: flex;
       justify-content: flex-end;
       gap: 9px;
       margin-top: 22px;
     }

     .sh-price-actions button {
       padding: 9px 17px;
       border: 1px solid #8c8f94;
       border-radius: 7px;
       background: #fff;
       cursor: pointer;
     }

     .sh-price-actions .sh-price-save {
       background: #2271b1;
       border-color: #2271b1;
       color: #fff;
       font-weight: 700;
     }

     .sh-price-actions button:disabled {
       opacity: .5;
       cursor: wait;
     }

     tr.sh-price-hide-editor {
       position: absolute !important;
       left: -100000px !important;
       width: 1px !important;
       height: 1px !important;
       overflow: hidden !important;
     }

     .sh-price-toast {
       position: fixed;
       right: 20px;
       bottom: 20px;
       z-index: 999999;
       max-width: 360px;
       padding: 13px 17px;
       border-radius: 8px;
       background: #08713a;
       color: #fff;
       box-shadow: 0 10px 30px #0003;
       font-size: 13px;
     }
   `;

   document.head.appendChild(style);

   function parsePrice(value) {
     const text = String(value ?? '').trim();

     // Gia rong la mot gia tri hop le de giu nguyen
     // tinh trang goc cua WooCommerce.
     if (text === '') return '';

     // Ho tro 20500000 va 20.500.000
     const cleaned = text.replace(/[.,\s]/g, '');

     if (!/^\d+$/.test(cleaned)) {
       throw new Error(
         'Giá không hợp lệ. Ví dụ: 20500000 hoặc 20.500.000.'
       );
     }

     const number = Number(cleaned);

     if (!Number.isSafeInteger(number) || number < 0) {
       throw new Error('Giá phải là số nguyên VND hợp lệ.');
     }

     return String(number);
   }

   function showPrice(value) {
     return value === ''
       ? ''
       : formatter.format(Number(value));
   }

   function toast(message) {
     document.querySelector('.sh-price-toast')?.remove();

     const node = document.createElement('div');
     node.className = 'sh-price-toast';
     node.textContent = message;
     document.body.appendChild(node);

     setTimeout(() => node.remove(), 4000);
   }

   function getProductData(id) {
     // Lay du lieu gia goc WooCommerce nhung san
     // trong danh sach san pham.
     const data = document.getElementById(
       'woocommerce_inline_' + id
     );

     if (!data) {
       throw new Error(
         'Không tìm thấy dữ liệu WooCommerce của sản phẩm.'
       );
     }

     const regularNode = data.querySelector('.regular_price');
     const saleNode = data.querySelector('.sale_price');

     if (!regularNode || !saleNode) {
       throw new Error(
         'WooCommerce chưa cung cấp đủ hai trường giá.'
       );
     }

     return {
       regular: parsePrice(regularNode.textContent),
       sale: parsePrice(saleNode.textContent)
     };
   }

   function waitForSave(id, oldRow) {
     return new Promise((resolve, reject) => {
       const list = document.querySelector('#the-list');

       if (!list) {
         reject(new Error('Không tìm thấy bảng sản phẩm.'));
         return;
       }

       let finished = false;

       const observer = new MutationObserver(check);

       const timer = setTimeout(() => {
         finish(new Error(
           'Chưa xác nhận được thao tác lưu. ' +
           'Hãy tải lại trang để kiểm tra.'
         ));
       }, 20000);

       function finish(error, result) {
         if (finished) return;

         finished = true;
         clearTimeout(timer);
         observer.disconnect();

         if (error) reject(error);
         else resolve(result);
       }

       function check() {
         const current = document.getElementById('post-' + id);

         if (
           current &&
           current !== oldRow &&
           current.isConnected
         ) {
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

   function openEditor(id, button) {
     if (busy) return;

     const row = document.getElementById('post-' + id);
     const quickEdit = row?.querySelector('.editinline');

     if (!row || !quickEdit) {
       alert('Không tìm thấy Quick Edit của sản phẩm.');
       return;
     }

     // Khong sua gia cho san pham bien the.
     if (
       /\b(product-type-variable|product-type-grouped|product-type-external)\b/
         .test(row.className)
     ) {
       alert(
         'Công cụ hiện chỉ hỗ trợ Simple Product. ' +
         'Sản phẩm biến thể phải sửa theo từng Variation.'
       );
       return;
     }

     let original;

     try {
       original = getProductData(id);
     } catch (err) {
       alert(err.message);
       return;
     }

     busy = true;
     button.disabled = true;

     let editor;
     let overlay;

     try {
       // Kich hoat Quick Edit goc, de WooCommerce
       // thuc hien cac thao tac khoi tao can thiet.
       quickEdit.click();

       editor = document.getElementById('edit-' + id);

       if (!editor) {
         throw new Error('Không mở được Quick Edit.');
       }

       const nativeRegular = editor.querySelector(
         'input[name="_regular_price"]'
       );

       const nativeSale = editor.querySelector(
         'input[name="_sale_price"]'
       );

       const nativeSave = editor.querySelector(
         'button.save, .inline-edit-save .save'
       );

       if (!nativeRegular || !nativeSale || !nativeSave) {
         throw new Error(
           'Không tìm thấy trường giá hoặc nút lưu WooCommerce.'
         );
       }

       // Kiểm tra WooCommerce da nap gia dung chua.
       // Neu chua, ngung thay vi luu nham cac truong.
       const loadedRegular = parsePrice(nativeRegular.value);
       const loadedSale = parsePrice(nativeSale.value);

       if (
         loadedRegular !== original.regular ||
         loadedSale !== original.sale
       ) {
         throw new Error(
           'Giá trong Quick Edit chưa khớp dữ liệu sản phẩm. ' +
           'Chưa thay đổi gì. Hãy kiểm tra Quick Edit thủ công.'
         );
       }

       editor.classList.add('sh-price-hide-editor');

       overlay = document.createElement('div');
       overlay.className = 'sh-price-overlay';

       overlay.innerHTML = `
         <div class="sh-price-box"
              role="dialog"
              aria-modal="true"
              aria-label="Sửa giá sản phẩm">

           <h3>Sửa giá sản phẩm #${id}</h3>

           <p class="sh-price-desc">
             Hai giá được tự động lấy từ WooCommerce.
             Chỉ cần thay đổi ô bạn muốn sửa.
           </p>

           <label for="sh-regular">Giá thường (VNĐ)</label>
           <input
             id="sh-regular"
             type="text"
             inputmode="numeric"
             autocomplete="off"
             placeholder="Chưa thiết lập">

           <label for="sh-sale">Giá khuyến mãi (VNĐ)</label>
           <input
             id="sh-sale"
             type="text"
             inputmode="numeric"
             autocomplete="off"
             placeholder="Chưa thiết lập">

           <div class="sh-price-hint">
             Nhập 20500000 hoặc 20.500.000.
             Ô nào không sửa sẽ giữ nguyên.
             Không cần nhập lại giá thường khi chỉ đổi giá KM.
           </div>

           <div class="sh-price-error" role="alert"></div>

           <div class="sh-price-actions">
             <button type="button" class="sh-price-cancel">
               Hủy
             </button>

             <button type="button" class="sh-price-save">
               Lưu giá
             </button>
           </div>
         </div>
       `;

       document.body.appendChild(overlay);

       const regularInput = overlay.querySelector('#sh-regular');
       const saleInput = overlay.querySelector('#sh-sale');
       const errorNode = overlay.querySelector('.sh-price-error');
       const saveButton = overlay.querySelector('.sh-price-save');
       const cancelButton = overlay.querySelector('.sh-price-cancel');

       regularInput.value = showPrice(original.regular);
       saleInput.value = showPrice(original.sale);

       // SoundHub thuong sua gia khuyen mai,
       // nen uu tien focus vao o nay.
       saleInput.focus();
       saleInput.select();

       let saving = false;

       function cleanup(revert = true) {
         document.removeEventListener('keydown', onKey);

         overlay?.remove();

         if (editor?.isConnected) {
           editor.classList.remove('sh-price-hide-editor');
         }

         if (revert) {
           try {
             window.inlineEditPost?.revert();
           } catch (err) {
             console.warn('[SoundHub Price]', err);
           }
         }

         busy = false;
         button.disabled = false;
       }

       function cancel() {
         if (!saving) cleanup();
       }

       function onKey(event) {
         if (event.key === 'Escape') cancel();
       }

       cancelButton.addEventListener('click', cancel);

       overlay.addEventListener('mousedown', event => {
         if (event.target === overlay) cancel();
       });

       document.addEventListener('keydown', onKey);

       async function savePrice() {
         if (saving) return;

         try {
           // Neu nguoi dung khong sua o nao, su dung gia goc.
           const newRegular = parsePrice(regularInput.value);
           const newSale = parsePrice(saleInput.value);

           // Gia thuong trong WooCommerce co the de trong.
           // Khong ep nguoi dung nhap lai.
           if (
             newRegular !== '' &&
             newSale !== '' &&
             Number(newSale) >= Number(newRegular)
           ) {
             throw new Error(
               'Giá khuyến mãi phải nhỏ hơn giá thường.'
             );
           }

           if (
             newRegular === original.regular &&
             newSale === original.sale
           ) {
             cleanup();
             return;
           }

           // Kiem tra lai truong gia truoc khi luu.
           if (
             parsePrice(nativeRegular.value) !== original.regular ||
             parsePrice(nativeSale.value) !== original.sale
           ) {
             throw new Error(
               'Dữ liệu giá đã thay đổi ngoài ý muốn. ' +
               'Hãy tải lại trang trước khi sửa.'
             );
           }

           errorNode.textContent = '';
           saving = true;
           saveButton.disabled = true;
           cancelButton.disabled = true;

           // Chi thay doi cac gia tri can thiet.
           if (newRegular !== original.regular) {
             nativeRegular.value = newRegular;
             nativeRegular.dispatchEvent(
               new Event('change', { bubbles: true })
             );
           }

           if (newSale !== original.sale) {
             nativeSale.value = newSale;
             nativeSale.dispatchEvent(
               new Event('change', { bubbles: true })
             );
           }

           const wait = waitForSave(id, row);

           nativeSave.click();
           await wait;

           // Doi chieu gia moi tu inline data sau khi WP cap nhat.
           const saved = getProductData(id);

           if (
             saved.regular !== newRegular ||
             saved.sale !== newSale
           ) {
             throw new Error(
               'WordPress đã phản hồi nhưng giá lưu chưa khớp. ' +
               'Hãy tải lại trang để kiểm tra.'
             );
           }

           cleanup(false);
           toast('Đã cập nhật giá sản phẩm thành công!');

         } catch (err) {
           console.error('[SoundHub Price Editor]', err);

           // Neu editor da bi thay the boi WordPress,
           // khong thu luu lai tren form cu.
           if (!editor.isConnected) {
             cleanup(false);
             alert(
               err.message ||
               'Chưa xác nhận được giá đã lưu. Hãy tải lại trang.'
             );
             return;
           }

           errorNode.textContent =
             err.message || 'Không thể lưu giá.';

           saving = false;
           saveButton.disabled = false;
           cancelButton.disabled = false;
         }
       }

       saveButton.addEventListener('click', savePrice);

       for (const field of [regularInput, saleInput]) {
         field.addEventListener('keydown', event => {
           if (event.key === 'Enter') {
             event.preventDefault();
             savePrice();
           }
         });
       }

     } catch (err) {
       console.error('[SoundHub Price Editor]', err);

       overlay?.remove();

       if (editor?.isConnected) {
         editor.classList.remove('sh-price-hide-editor');
       }

       try {
         window.inlineEditPost?.revert();
       } catch {}

       busy = false;
       button.disabled = false;

       alert(err.message || 'Không thể mở bảng sửa giá.');
     }
   }

   function render() {
     const list = document.querySelector('#the-list');
     if (!list) return;

     list.querySelectorAll('tr[id^="post-"]').forEach(row => {
       const id = row.id.match(/^post-(\d+)$/)?.[1];
       const priceCell = row.querySelector('td.column-price');

       if (
         !id ||
         !priceCell ||
         priceCell.querySelector('.sh-price-button')
       ) return;

       const button = document.createElement('button');

       button.type = 'button';
       button.className = 'sh-price-button';
       button.textContent = '✎ Sửa giá';

       button.addEventListener('click', () => {
         openEditor(id, button);
       });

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
     '[SoundHub] WooCommerce Quick Price Editor v1.2 ready'
   );
 })();
