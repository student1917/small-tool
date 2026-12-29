
 // ==UserScript==
 // @name         SoundHub - Variation Color Fix
 // @namespace    https://soundhub.vn/
 // @version      1.0.0
 // @description  Dong bo mau thuoc tinh sang bien the WooCommerce
 // @match        https://soundhub.vn/wp-admin/post.php*
 // @match        https://soundhub.vn/wp-admin/post-new.php*
 // @grant        unsafeWindow
 // @run-at       document-idle
 // ==/UserScript==

 (function () {
     'use strict';

     const PAGE = typeof unsafeWindow !== 'undefined'
         ? unsafeWindow
         : window;

     const $ = PAGE.jQuery || window.jQuery;

     const CONFIG = {
         checkInterval: 100,
         maxDuration: 15000,
         colorTaxonomy: 'pa_mau-sac'
     };

     let timer = null;
     let running = false;

     function log(...args) {
         console.log('[SoundHub Color Fix]', ...args);
     }

     function getParentColor() {
         const box = document.querySelector(
             '#product_attributes ' +
             '.woocommerce_attribute[data-taxonomy="pa_mau-sac"]'
         );

         if (!box) return null;

         const select = box.querySelector(
             'select.attribute_values'
         );

         if (!select) return null;

         const selected = Array.from(select.selectedOptions)
             .filter(option => option.value);

         if (selected.length !== 1) return null;

         return {
             value: selected[0].value,
             text: selected[0].textContent.trim()
         };
     }

     function getVariations() {
         return Array.from(document.querySelectorAll(
             '#variable_product_options .woocommerce_variation'
         ));
     }

     function getVariationColorSelect(variation) {
         return Array.from(variation.querySelectorAll(
             'select[name^="attribute_"]'
         )).find(select =>
             select.name.startsWith(
                 'attribute_' + CONFIG.colorTaxonomy + '['
             )
         ) || null;
     }

     function updateColor() {
         const color = getParentColor();

         if (!color) {
             return {
                 ok: false,
                 reason: 'Chưa xác định được duy nhất màu mới.'
             };
         }

         const variations = getVariations();

         // Không tự sửa nếu nhiều biến thể để tránh sai sản phẩm.
         if (variations.length !== 1) {
             return {
                 ok: false,
                 reason: 'Chỉ tự đồng bộ khi có đúng 1 biến thể.'
             };
         }

         const variation = variations[0];
         const select = getVariationColorSelect(variation);

         if (!select) {
             return {
                 ok: false,
                 reason: 'Không tìm thấy trường màu của biến thể.'
             };
         }

         if (select.value === color.value) {
             return {
                 ok: true,
                 changed: false,
                 color: color.text
             };
         }

         let option = Array.from(select.options).find(
             item => item.value === color.value
         );

         if (!option) {
             option = new Option(
                 color.text,
                 color.value,
                 false,
                 false
             );
             select.add(option);
         }

         select.value = color.value;

         select.dispatchEvent(new Event('input', {
             bubbles: true
         }));

         select.dispatchEvent(new Event('change', {
             bubbles: true
         }));

         if ($) {
             $(select).trigger('change');
         }

         variation.classList.add('variation-needs-update');

         if (select.value !== color.value) {
             return {
                 ok: false,
                 reason: 'Không thể chọn màu mới trong biến thể.'
             };
         }

         return {
             ok: true,
             changed: true,
             color: color.text
         };
     }

     function stop() {
         if (timer) {
             clearInterval(timer);
             timer = null;
         }

         running = false;
     }

     function start() {
         stop();

         const startedAt = Date.now();
         running = true;

         log('Bắt đầu theo dõi đồng bộ màu biến thể.');

         timer = setInterval(() => {
             if (Date.now() - startedAt > CONFIG.maxDuration) {
                 stop();
                 log('Hết thời gian kiểm tra màu.');
                 return;
             }

             const result = updateColor();

             if (result.ok && result.changed) {
                 log('Đã đổi màu biến thể:', result.color);

                 // Tiếp tục kiểm tra để tránh WooCommerce
                 // render lại dropdown với giá trị cũ.
                 return;
             }

             if (!result.ok) {
                 log(result.reason);
             }
         }, CONFIG.checkInterval);
     }

     // Chỉ kích hoạt khi bấm ÁP DỤNG trong script v2.4.
     document.addEventListener('click', event => {
         const button = event.target.closest('.sh-apply');

         if (!button) return;

         const panel = button.closest(
             '#soundhub-auto-attr-ui-v240'
         );

         if (!panel) return;

         start();
     }, true);

     window.addEventListener('beforeunload', stop);

     log('SoundHub Variation Color Fix đã sẵn sàng.');

 })();
