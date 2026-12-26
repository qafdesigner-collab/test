import { AsyncLocalStorage } from 'node:async_hooks';
import { setLangSource } from '../public/i18n.js';

// t() answers in the language of whatever is being handled: the browser of a request, or the reader of a message that is written without one.
const store = new AsyncLocalStorage();
setLangSource(() => store.getStore());
export const inLang = (lang, fn) => store.run(lang, fn);
