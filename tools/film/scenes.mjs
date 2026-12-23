// Shared scene table for the Verba launch film (120 s, 24 fps, 1920×1080 design space).
// The visual timeline lives in tools/film/film.js; keep the scene windows in step.
export const FILM = { width: 1920, height: 1080, fps: 24, duration: 120 };

export const VOICE = "en-US-AndrewNeural";

export const SCENES = [
  {
    id: 1,
    slug: "lost",
    start: 0,
    end: 15,
    offset: 0.8,
    rate: "+10%",
    text: "The internet connects the world. But understanding it isn't always easy. Different languages. Unfamiliar words. Documents you can't fully understand. And constant interruptions just to translate what you're reading.",
  },
  {
    id: 2,
    slug: "friction",
    start: 15,
    end: 30,
    offset: 0.8,
    rate: "+10%",
    text: "Every tab switch breaks your concentration. Every copy-and-paste interrupts your workflow. Understanding information shouldn't require leaving the place where you found it.",
  },
  {
    id: 3,
    slug: "meet",
    start: 30,
    end: 45,
    offset: 0.9,
    rate: "+10%",
    text: "Meet Verba. A smarter way to translate what you read, right where you read it. No unnecessary tab switching. No complicated workflow. Just select, translate and keep going.",
  },
  {
    id: 4,
    slug: "read",
    start: 45,
    end: 65,
    offset: 0.8,
    rate: "+10%",
    text: "Translate selected text instantly with a simple keyboard shortcut. Discover unfamiliar words just by hovering over them. Or transform an entire webpage into a bilingual reading experience. Switch between translated and original content whenever you want.",
  },
  {
    id: 5,
    slug: "documents",
    start: 65,
    end: 85,
    offset: 0.8,
    rate: "+10%",
    text: "And the experience doesn't stop at your browser. Open and translate PDF documents, Word files and Excel spreadsheets directly through Verba's built-in reader. Research, study and work across different formats without breaking your flow.",
  },
  {
    id: 6,
    slug: "choice",
    start: 85,
    end: 100,
    offset: 0.6,
    rate: "+10%",
    text: "Choose how you translate. Use on-device processing, free translation APIs or supported AI engines. With support for 68 languages, automatic language detection and right-to-left text, Verba adapts to the way you read.",
  },
  {
    id: 7,
    slug: "privacy",
    start: 100,
    end: 112,
    offset: 0.25,
    rate: "+24%",
    text: "Powerful tools shouldn't come at the cost of unnecessary complexity. Verba is designed with privacy in mind. No accounts. No sign-ups. No analytics. No tracking. Just a more focused way to understand the digital world.",
  },
  {
    id: 8,
    slug: "reveal",
    start: 112,
    end: 120,
    offset: 1.5,
    rate: "+6%",
    text: "Verba. Understand more. Switch less.",
  },
];
