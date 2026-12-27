export interface ThemeStyleReader {
	getPropertyValue(name: string): string;
}

export function bkThemeColors(styles: ThemeStyleReader) {
	return {
		bg: styles.getPropertyValue("--bg").trim(),
		paper: styles.getPropertyValue("--paper").trim(),
		line: styles.getPropertyValue("--line").trim(),
		"line-strong": styles.getPropertyValue("--line-strong").trim(),
		text: styles.getPropertyValue("--ink").trim(),
		"text-light": styles.getPropertyValue("--muted").trim(),
		accent: styles.getPropertyValue("--accent").trim(),
		"accent-soft": styles.getPropertyValue("--accent-soft").trim(),
	};
}
