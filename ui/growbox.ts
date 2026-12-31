/** Ô nhập cao theo chữ trong nó, tới 240px thì cuộn. */
export const growBox = (el: HTMLTextAreaElement) => {
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
};
