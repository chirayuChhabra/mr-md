import type {
	AnimationBlock,
	AnimationOptions,
	Block,
	CalloutBlock,
	ColumnItem,
	ColumnsBlock,
	ColumnsOptions,
	HeadingBlock,
	ImageBlock,
	MarkdownBlock,
	MediaBlock,
	MediaOptions,
	QuizBlock,
	SectionBlock,
	SimulationBlock,
	SimulationOptions,
	StepsBlock,
	StepsOptions,
	WorldBlock,
	WorldOptions,
	YouTubeBlock,
	YouTubeOptions,
} from "../types.js";
import {
	extractYouTubeId,
	extractYouTubeStart,
	inferMediaKind,
	isYouTubeUrl,
} from "./utils.js";

export const DEFAULT_SIMULATION_HEIGHT = 420;
export const DEFAULT_ANIMATION_HEIGHT = 360;

export abstract class LessonBlocks {
	protected blocks: Block[] = [];

	// Must be implemented by LessonBuilder to get base paths for config loading
	protected abstract get contentBase(): string | undefined;

	add(src: `${string}.md` | `${string}.mdx`): this;
	add(src: `${string}.json`, opts?: Pick<QuizBlock, "label" | "caption">): this;
	add(
		src: `${string}.mp4` | `${string}.webm` | `${string}.mov`,
		opts?: Omit<MediaOptions, "kind">,
	): this;
	add(
		src: `${string}.mp3` | `${string}.wav` | `${string}.ogg` | `${string}.m4a`,
		opts?: Omit<MediaOptions, "kind">,
	): this;

	add(src: string, opts?: unknown): this;
	add(src: string, opts: unknown = {}): this {
		const lower = src.toLowerCase();
		if (lower.endsWith(".md") || lower.endsWith(".mdx"))
			return this.markdown(src);
		if (lower.endsWith(".json"))
			return this.quiz(src, opts as Pick<QuizBlock, "label" | "caption">);

		if (lower.endsWith(".js") || lower.endsWith(".ts")) {
			throw new Error(
				`Ambiguous use of .add("${src}"). ` +
					`Enable "@mr-md/simulations" in mrmd.config.json and use .lab("${src}") to mount it as an interactive simulation, ` +
					`or embed it using standard markdown code blocks via .markdown().`,
			);
		}

		if (lower.match(/\.(mp4|webm|mov)$/))
			return this.video(src, opts as Omit<MediaOptions, "kind">);
		if (lower.match(/\.(mp3|wav|ogg|m4a)$/))
			return this.audio(src, opts as Omit<MediaOptions, "kind">);
		if (isYouTubeUrl(src)) return this.youtube(src, opts as YouTubeOptions);

		return this.markdown(src);
	}

	heading(src: string, title?: string): this {
		this.blocks.push({ type: "heading", src, title } as HeadingBlock);
		return this;
	}

	markdown(src: string): this {
		this.blocks.push({ type: "markdown", src } as MarkdownBlock);
		return this;
	}

	content(src: string): this {
		return this.markdown(src);
	}

	section(src: string, label?: string): this {
		this.blocks.push({ type: "section", src, label } as SectionBlock);
		return this;
	}

	important(src: string): this {
		this.blocks.push({ type: "important", src } as CalloutBlock);
		return this;
	}

	warning(src: string): this {
		this.blocks.push({ type: "warning", src } as CalloutBlock);
		return this;
	}

	tip(src: string): this {
		this.blocks.push({ type: "tip", src } as CalloutBlock);
		return this;
	}

	note(src: string): this {
		this.blocks.push({ type: "note", src } as CalloutBlock);
		return this;
	}

	callout(type: CalloutBlock["type"], src: string): this {
		this.blocks.push({ type, src } as CalloutBlock);
		return this;
	}

	columns(columns: ColumnItem[], opts: ColumnsOptions = {}): this {
		this.blocks.push({ type: "columns", columns, ...opts } as ColumnsBlock);
		return this;
	}

	steps(src: string, opts: StepsOptions = {}): this {
		this.blocks.push({
			type: "steps",
			src,
			...opts,
			...(opts.steps !== undefined ? { steps: opts.steps } : {}),
		} as StepsBlock);
		return this;
	}

	simulation(
		src: string,
		opts: SimulationOptions | Record<string, unknown> = {},
		height?: number,
	): this {
		const extra = height !== undefined ? { height } : {};
		this.blocks.push({
			type: "simulation",
			src,
			...opts,
			...extra,
		} as SimulationBlock);
		return this;
	}

	lab(src: string, opts: SimulationOptions & StepsOptions = {}): this {
		return this.simulation(src, { controls: "interactive", ...opts });
	}

	world(
		src: string,
		opts: WorldOptions | Record<string, unknown> = {},
		height?: number,
	): this {
		const extra = height !== undefined ? { height } : {};
		this.blocks.push({
			type: "world",
			src,
			...opts,
			...extra,
		} as WorldBlock);
		return this;
	}

	animation(src: string, opts: AnimationOptions = {}): this {
		this.blocks.push({
			type: "animation",
			src,
			loop: opts.loop ?? true,
			height: opts.height ?? DEFAULT_ANIMATION_HEIGHT,
			label: opts.label,
			caption: opts.caption,
			accent: opts.accent ?? "neutral",
		} as AnimationBlock);
		return this;
	}

	media(src: string, opts: MediaOptions = {}): this {
		this.blocks.push({
			type: "media",
			src,
			kind: opts.kind ?? inferMediaKind(src),
			alt: opts.alt,
			label: opts.label,
			caption: opts.caption,
			credit: opts.credit,
			poster: opts.poster,
			controls: opts.controls ?? true,
		} as MediaBlock);
		return this;
	}

	image(
		src: string,
		opts: { caption?: string; label?: string; accent?: string } = {},
	): this {
		this.blocks.push({
			type: "image",
			src,
			...opts,
		} as ImageBlock);
		return this;
	}

	video(src: string, opts: Omit<MediaOptions, "kind"> = {}): this {
		return this.media(src, { ...opts, kind: "video" });
	}

	youtube(idOrUrl: string, opts: YouTubeOptions = {}): this {
		const start = opts.start ?? extractYouTubeStart(idOrUrl);
		this.blocks.push({
			type: "youtube",
			id: extractYouTubeId(idOrUrl),
			...(start != null ? { start } : {}),
			label: opts.label,
			caption: opts.caption,
		} as YouTubeBlock);
		return this;
	}

	audio(src: string, opts: Omit<MediaOptions, "kind"> = {}): this {
		return this.media(src, { ...opts, kind: "audio" });
	}

	quiz(src: string, opts: Pick<QuizBlock, "label" | "caption"> = {}): this {
		this.blocks.push({ type: "quiz", src, ...opts } as QuizBlock);
		return this;
	}
}
