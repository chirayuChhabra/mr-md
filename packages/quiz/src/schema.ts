import { z } from "zod";

export const quizSettingsSchema = z.strictObject({
	retry: z.boolean().optional(),
	explanations: z.boolean().optional(),
});

export type QuizExtensionSettings = z.infer<typeof quizSettingsSchema>;

export interface QuizQuestion {
	q: string;
	options: string[];
	answer: number;
	explanation?: string;
}

export interface QuizFile {
	questions: QuizQuestion[];
}
