import { escapeHtml } from "../shared/fallback-highlight.js";
import { getCaretCoordinates } from "./caret.js";
import { getCompletions } from "./completion-engine.js";
import type { AutocompleteItem, AutocompleteKind } from "./language-dicts.js";

const KIND_BADGE: Record<AutocompleteKind, string> = {
	keyword: "kw",
	function: "fn",
	snippet: "snip",
	property: "prop",
	variable: "var",
};

export class BkAutocomplete {
	private static activeInstance: BkAutocomplete | null = null;
	private textarea: HTMLTextAreaElement;
	private runner: HTMLElement;
	private popup: HTMLDivElement;
	public isOpen = false;
	private items: AutocompleteItem[] = [];
	private selectedIndex = 0;
	private replaceStart = 0;
	private replaceEnd = 0;
	private activePrefix = "";
	private onCodeChanged: () => void;
	private eventsAbort: AbortController | null = null;

	constructor(
		textarea: HTMLTextAreaElement,
		runner: HTMLElement,
		onCodeChanged: () => void,
	) {
		this.textarea = textarea;
		this.runner = runner;
		this.onCodeChanged = onCodeChanged;

		this.popup = document.createElement("div");
		this.popup.className = "bk-autocomplete-popup";
		this.popup.setAttribute("role", "listbox");
		this.popup.style.display = "none";
		document.body.appendChild(this.popup);

		this.bindEvents();
	}

	private bindEvents(): void {
		this.eventsAbort?.abort();
		this.eventsAbort = new AbortController();
		const { signal } = this.eventsAbort;
		window.addEventListener(
			"resize",
			() => {
				if (this.isOpen) this.close();
			},
			{ signal },
		);
		window.addEventListener(
			"scroll",
			() => {
				if (this.isOpen) this.close();
			},
			{ passive: true, signal },
		);
		document.addEventListener(
			"click",
			(e) => {
				if (
					this.isOpen &&
					!this.popup.contains(e.target as Node) &&
					e.target !== this.textarea
				) {
					this.close();
				}
			},
			{ signal },
		);
	}

	public handleInput(): void {
		if (this.textarea.hasAttribute("readonly")) {
			this.close();
			return;
		}
		const result = getCompletions(
			this.textarea.value,
			this.textarea.selectionStart,
			this.runner.getAttribute("data-lang") || "javascript",
		);
		if (!result || result.items.length === 0) {
			this.close();
			return;
		}
		this.applyResult(result);
	}

	private applyResult(
		result: NonNullable<ReturnType<typeof getCompletions>>,
	): void {
		this.items = result.items;
		this.replaceStart = result.replaceStart;
		this.replaceEnd = result.replaceEnd;
		this.activePrefix = result.prefix;
		this.selectedIndex = 0;
		this.render();
		this.position();
		this.show();
	}

	public handleKeyDown(e: KeyboardEvent): boolean {
		if ((e.ctrlKey || e.metaKey) && e.code === "Space") {
			e.preventDefault();
			const result = getCompletions(
				this.textarea.value,
				this.textarea.selectionStart,
				this.runner.getAttribute("data-lang") || "javascript",
			);
			if (result && result.items.length > 0) {
				this.applyResult(result);
				return true;
			}
			return false;
		}

		if (!this.isOpen) return false;
		if (e.key === "Tab" && e.shiftKey) {
			this.close();
			return false;
		}
		if (
			e.key === "ArrowLeft" ||
			e.key === "ArrowRight" ||
			e.key === "Home" ||
			e.key === "End"
		) {
			this.close();
			return false;
		}

		switch (e.key) {
			case "ArrowDown":
				e.preventDefault();
				this.selectedIndex = (this.selectedIndex + 1) % this.items.length;
				this.updateActiveItem();
				return true;
			case "ArrowUp":
				e.preventDefault();
				this.selectedIndex =
					(this.selectedIndex - 1 + this.items.length) % this.items.length;
				this.updateActiveItem();
				return true;
			case "Tab":
			case "Enter":
				e.preventDefault();
				this.selectItem(this.selectedIndex);
				return true;
			case "Escape":
				e.preventDefault();
				this.close();
				return true;
			case "PageDown":
				e.preventDefault();
				this.selectedIndex = Math.min(
					this.items.length - 1,
					this.selectedIndex + 4,
				);
				this.updateActiveItem();
				return true;
			case "PageUp":
				e.preventDefault();
				this.selectedIndex = Math.max(0, this.selectedIndex - 4);
				this.updateActiveItem();
				return true;
			default:
				return false;
		}
	}

	public selectItem(index: number): void {
		const item = this.items[index];
		if (!item) return;

		let insertText = item.insertText || item.label;
		let cursorTargetOffset = insertText.length;
		if (insertText.includes("$1")) {
			cursorTargetOffset = insertText.indexOf("$1");
			insertText = insertText.replace("$1", "");
		} else if (insertText.endsWith("()")) {
			cursorTargetOffset = insertText.length - 1;
		}

		const targetCursor = this.replaceStart + cursorTargetOffset;
		this.textarea.focus();
		this.textarea.setSelectionRange(this.replaceStart, this.replaceEnd);

		if (document.queryCommandSupported?.("insertText")) {
			document.execCommand("insertText", false, insertText);
		} else {
			this.textarea.setRangeText(
				insertText,
				this.replaceStart,
				this.replaceEnd,
				"end",
			);
		}

		this.textarea.setSelectionRange(targetCursor, targetCursor);
		this.close();
		this.onCodeChanged();
	}

	private render(): void {
		this.popup.innerHTML = "";
		this.items.forEach((item, index) => {
			const row = document.createElement("div");
			row.className = `bk-autocomplete-item ${index === this.selectedIndex ? "active" : ""}`;
			row.setAttribute("role", "option");
			row.setAttribute(
				"aria-selected",
				index === this.selectedIndex ? "true" : "false",
			);
			row.addEventListener("mousedown", (e) => {
				e.preventDefault();
				this.selectItem(index);
			});

			const labelEl = document.createElement("div");
			labelEl.className = "bk-autocomplete-label";
			if (
				this.activePrefix &&
				item.label.toLowerCase().startsWith(this.activePrefix.toLowerCase())
			) {
				const matchLen = this.activePrefix.length;
				labelEl.innerHTML = `<span class="bk-autocomplete-match">${escapeHtml(item.label.slice(0, matchLen))}</span>${escapeHtml(item.label.slice(matchLen))}`;
			} else {
				labelEl.textContent = item.label;
			}

			const badge = KIND_BADGE[item.kind];
			const badgeEl = document.createElement("span");
			badgeEl.className = `bk-autocomplete-badge ${badge}`;
			badgeEl.textContent = badge;

			row.appendChild(labelEl);
			row.appendChild(badgeEl);
			this.popup.appendChild(row);
		});

		const footerEl = document.createElement("div");
		footerEl.className = "bk-autocomplete-footer";
		footerEl.innerHTML =
			"<span><kbd>Tab</kbd> / <kbd>↵</kbd> select</span><span><kbd>Esc</kbd> exit</span>";
		this.popup.appendChild(footerEl);
	}

	private updateActiveItem(): void {
		const children = this.popup.children;
		for (let i = 0; i < children.length; i++) {
			const child = children[i] as HTMLElement;
			if (child.classList.contains("bk-autocomplete-footer")) continue;
			const isActive = i === this.selectedIndex;
			child.classList.toggle("active", isActive);
			child.setAttribute("aria-selected", isActive ? "true" : "false");
			if (isActive) child.scrollIntoView({ block: "nearest" });
		}
	}

	private position(): void {
		const caretCoords = getCaretCoordinates(
			this.textarea,
			this.textarea.selectionStart,
		);
		const textareaRect = this.textarea.getBoundingClientRect();
		const caretTopInViewport =
			textareaRect.top + (caretCoords.top - this.textarea.scrollTop);
		const caretLeftInViewport =
			textareaRect.left + (caretCoords.left - this.textarea.scrollLeft);

		if (
			caretTopInViewport < textareaRect.top ||
			caretTopInViewport > textareaRect.bottom ||
			caretLeftInViewport < textareaRect.left ||
			caretLeftInViewport > textareaRect.right
		) {
			this.close();
			return;
		}

		const popupHeight = 220;
		const popupWidth = 240;
		let top = caretTopInViewport + caretCoords.lineHeight + 4;
		if (top + popupHeight > window.innerHeight - 10) {
			top = Math.max(10, caretTopInViewport - popupHeight - 4);
		}
		let left = caretLeftInViewport;
		if (left + popupWidth > window.innerWidth - 16) {
			left = Math.max(16, window.innerWidth - popupWidth - 16);
		}
		if (left < 16) left = 16;

		this.popup.style.top = `${Math.round(top)}px`;
		this.popup.style.left = `${Math.round(left)}px`;
	}

	public show(): void {
		if (
			BkAutocomplete.activeInstance &&
			BkAutocomplete.activeInstance !== this
		) {
			BkAutocomplete.activeInstance.close();
		}
		BkAutocomplete.activeInstance = this;
		this.isOpen = true;
		this.popup.style.display = "block";
		this.updateActiveItem();
	}

	public close(): void {
		if (BkAutocomplete.activeInstance === this) {
			BkAutocomplete.activeInstance = null;
		}
		this.isOpen = false;
		this.popup.style.display = "none";
	}

	public destroy(): void {
		this.eventsAbort?.abort();
		this.eventsAbort = null;
		this.close();
		this.popup.parentElement?.removeChild(this.popup);
	}
}
