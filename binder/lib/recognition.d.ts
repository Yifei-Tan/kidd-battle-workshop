// Future extension only. No recognizer, image upload route, UI or model dependency exists.
export type ImageInput = { fileReference: string; mimeType: string; width?: number; height?: number };
export type RecognitionEntry = {
  quantity?: number;
  candidates: { code?: string; printingId?: string; confidence: number }[];
  region?: { x: number; y: number; width: number; height: number };
};
export interface CardPhotoRecognizer { recognize(input: ImageInput): Promise<RecognitionEntry[]>; }
export interface DeckImageRecognizer { recognize(input: ImageInput): Promise<{ entries: RecognitionEntry[]; warnings: string[] }>; }
