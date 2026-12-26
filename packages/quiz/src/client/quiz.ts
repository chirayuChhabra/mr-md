export function bkWireQuizzes(): void {
	document.addEventListener("click", (e) => {
		const retry = (e.target as HTMLElement | null)?.closest<HTMLElement>(
			".bk-quiz-retry",
		);
		if (retry) {
			const question = retry.closest(".bk-question");
			question
				?.querySelectorAll<HTMLButtonElement>(".bk-opt")
				.forEach((option) => {
					option.disabled = false;
					option.classList.remove("correct", "wrong", "disabled");
				});
			const explanation =
				question?.querySelector<HTMLElement>(".bk-explanation");
			if (explanation) explanation.hidden = true;
			retry.hidden = true;
			question?.querySelector<HTMLButtonElement>(".bk-opt")?.focus();
			return;
		}
		const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>(
			".bk-opt",
		);
		if (!btn) return;

		const question = btn.closest(".bk-question");
		if (!question) return;

		const qid = question.id;
		const quiz = question.closest<HTMLElement>(".bk-quiz");
		const dataEl = quiz ? quiz.querySelector(".bk-quiz-data") : null;
		let isCorrect = false;

		let answers: number[] = [];
		if (dataEl) {
			try {
				let raw = (dataEl.textContent || "").trim();
				if (raw.startsWith('"') && raw.endsWith('"')) {
					raw = raw.slice(1, -1).trim();
				}
				const decoded = atob(raw);
				answers = JSON.parse(decoded) as number[];
				const match = qid.match(/-q(\d+)$/);
				if (match) {
					const qi = Number.parseInt(match[1], 10);
					const optIdx = Number.parseInt(btn.dataset.optIdx || "-1", 10);
					isCorrect = answers[qi] === optIdx;
				}
			} catch (err) {
				console.warn("Failed to parse quiz answers from data element:", err);
			}
		}

		question.querySelectorAll<HTMLButtonElement>(".bk-opt").forEach((b) => {
			b.disabled = true;
			const optIdx = Number.parseInt(b.dataset.optIdx || "-1", 10);
			const match = qid.match(/-q(\d+)$/);
			if (
				dataEl &&
				match &&
				answers[Number.parseInt(match[1], 10)] === optIdx
			) {
				b.classList.add("correct");
				return;
			}

			if (b === btn && isCorrect) {
				b.classList.add("correct");
			} else if (b === btn && !isCorrect) {
				b.classList.add("wrong");
			} else {
				b.classList.add("disabled");
			}
		});
		const exp = document.getElementById(`${qid}-exp`);
		if (exp && quiz?.dataset.bkExplanations !== "false") exp.hidden = false;
		const retryButton = question.querySelector<HTMLElement>(".bk-quiz-retry");
		if (retryButton) retryButton.hidden = false;
	});
}
