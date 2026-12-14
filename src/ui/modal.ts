export interface ModalButton {
  label: string;
  sub?: string;
  primary?: boolean;
  onClick: () => void;
}

/** One centred brass dialog for station screens, the fork choice and game over. */
export class Modal {
  private readonly el = document.getElementById('modal')!;
  private readonly title = document.getElementById('modal-title')!;
  private readonly body = document.getElementById('modal-body')!;
  private readonly buttons = document.getElementById('modal-buttons')!;

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }

  show(title: string, lines: string[], buttons: ModalButton[]): void {
    this.title.textContent = title;
    this.body.replaceChildren(
      ...lines.map((l) => {
        const p = document.createElement('p');
        p.textContent = l;
        return p;
      }),
    );
    this.buttons.replaceChildren(
      ...buttons.map((b) => {
        const btn = document.createElement('button');
        if (b.primary) btn.className = 'primary';
        const main = document.createElement('div');
        main.textContent = b.label;
        btn.appendChild(main);
        if (b.sub) {
          const sub = document.createElement('div');
          sub.className = 'sub';
          sub.textContent = b.sub;
          btn.appendChild(sub);
        }
        btn.addEventListener('click', () => {
          this.hide();
          b.onClick();
        });
        return btn;
      }),
    );
    this.el.classList.remove('hidden');
  }

  hide(): void {
    this.el.classList.add('hidden');
  }
}
