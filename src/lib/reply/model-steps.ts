import "server-only";
import { generateStructured, type CallRecorder } from "@/lib/ai/generate";
import { answerSchema, ANSWER_INSTRUCTIONS, buildAnswerPrompt, type AnswerInput, type ModelAnswer } from "./answer";
import { buildClassifyPrompt, CLASSIFY_INSTRUCTIONS, type ClassifyInput } from "./classify";
import { classificationSchema, type Classification } from "./types";

type StepOptions = {
  /** For the logs: which conversation the call belongs to. */
  threadId?: number;
  /** Only the evaluation sets this, so that it writes nothing to the database. */
  recorder?: CallRecorder;
  /** A web request must finish before the host cuts it off (see generateStructured). */
  deadlineAt?: number;
};

/**
 * The two things the model does for the reply agent, as plain functions that decideReply() can call.
 * Both are "short" tasks (a few hundred tokens), so Groq can serve them if Gemini is busy.
 */
export function modelSteps(options: StepOptions = {}) {
  return {
    classify: (input: ClassifyInput): Promise<Classification> =>
      generateStructured({
        purpose: "classify_reply",
        schema: classificationSchema,
        instructions: CLASSIFY_INSTRUCTIONS,
        prompt: buildClassifyPrompt(input),
        size: "short",
        ...options,
      }),

    writeAnswer: (input: AnswerInput): Promise<ModelAnswer> =>
      generateStructured({
        purpose: "write_answer",
        schema: answerSchema,
        instructions: ANSWER_INSTRUCTIONS,
        prompt: buildAnswerPrompt(input),
        size: "short",
        temperature: 0.3,
        ...options,
      }),
  };
}
