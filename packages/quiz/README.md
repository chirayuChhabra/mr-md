# @mr-md/quiz

Interactive multiple-choice quiz extension for [mr-md](https://www.npmjs.com/package/mr-md).

Supports `.quiz.md` files, `.json` quiz files, and inline `<quiz>` / `:::quiz` blocks with Markdown and KaTeX math in questions, options, and explanations.

## Install

```bash
bun add mr-md @mr-md/quiz
# or
npm install mr-md @mr-md/quiz
```

## Configure

Add `@mr-md/quiz` to `extensions` in `mrmd.config.json`:

```json
{
  "extensions": ["@mr-md/quiz"]
}
```

Pass options directly if needed:

```json
{
  "extensions": [
    ["@mr-md/quiz", { "retry": true, "explanations": true }]
  ]
}
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `retry` | `boolean` | `learning.retry` (`false`) | Show a **Try again** button after answering a question. |
| `explanations` | `boolean` | `learning.explanations` (`true`) | Reveal the blockquote or `explanation` field after answering. |

## Usage

Embed a `.quiz.md` or `.json` file with image syntax:

```markdown
![Check your understanding](./quizzes/sample.quiz.md)
![Practice](./quizzes/sample.json)
```

Or use an inline tag/directive:

```markdown
<quiz src="./quizzes/sample.quiz.md" label="Quick check" />

:::quiz label="Inline check"
## What is 2 + 2?
-- 3
++ 4
> Two plus two equals four.
:::
```

Answers are embedded in the generated HTML for instant client-side feedback. Use this for practice checks rather than graded exams.
