// API.Bible fair-use tracker, loaded in index.html (https://docs.api.bible/resources/fair-use/)
interface Window {
  fums?: (action: "trackView" | "config", data: unknown) => void;
}
