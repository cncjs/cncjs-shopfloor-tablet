/*
 * A confirmation sheet for actions that are easy to tap by mistake.
 *
 * One <dialog> in index.html serves every confirmation. Cancel, Escape and a
 * tap outside all count as "no".
 */

import { $ } from '../dom.js';

/**
 * @brief Connects the confirmation sheet.
 * @param root - the document
 * @return an object with ask({ title, message, confirmLabel }), which resolves to true when confirmed
 */
export function createConfirm(root = document) {
    const dialog = $('#confirm-dialog', root);
    const title = $('#confirm-title', root);
    const message = $('#confirm-message', root);
    const okButton = $('#confirm-ok', root);
    let pending = null;

    dialog.addEventListener('close', () => {
        const resolve = pending;
        pending = null;
        resolve?.(dialog.returnValue === 'ok');
    });
    // A tap on the backdrop lands on the dialog element itself.
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) {
            dialog.close('cancel');
        }
    });

    return {
        /**
         * @brief Shows the sheet and waits for the answer.
         * @param options.title - the question, e.g. 'Zero X and Y?'
         * @param options.message - what will happen, with the values that change
         * @param options.confirmLabel - the text of the confirm button
         * @return a promise of true (confirmed) or false
         */
        ask({ title: titleText, message: messageText, confirmLabel }) {
            if (dialog.open) {
                dialog.close('cancel');
            }
            title.textContent = titleText;
            message.textContent = messageText;
            okButton.textContent = confirmLabel;
            dialog.returnValue = '';
            dialog.showModal();
            okButton.focus();
            return new Promise((resolve) => {
                pending = resolve;
            });
        }
    };
}
