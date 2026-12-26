import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(scriptDirectory, "../public");

const targetDirectories = ["gallery", "service"];
const rootImages = ["hero.png", "login-bg.jpg"];

async function convertImage(filePath) {
  const extension = path.extname(filePath).toLowerCase();

  if (![".jpg", ".jpeg", ".png"].includes(extension)) {
    return;
  }

  const parsed = path.parse(filePath);
  const outputPath = path.join(parsed.dir, `${parsed.name}.webp`);

  const maxWidth = filePath.toLowerCase().includes("login-bg")
    ? 1600
    : filePath.toLowerCase().includes("hero")
      ? 1800
      : filePath.toLowerCase().includes("service")
        ? 1200
        : 1600;

  const originalStats = await fs.stat(filePath);

  await sharp(filePath)
    .rotate()
    .resize({
      width: maxWidth,
      withoutEnlargement: true,
    })
    .webp({
      quality: 80,
      effort: 5,
    })
    .toFile(outputPath);

  const optimizedStats = await fs.stat(outputPath);

  console.log(
    `${path.relative(publicDirectory, filePath)}: ` +
      `${(originalStats.size / 1024).toFixed(1)} KB → ` +
      `${(optimizedStats.size / 1024).toFixed(1)} KB`
  );
}

async function walkDirectory(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      await walkDirectory(fullPath);
    } else if (entry.isFile()) {
      await convertImage(fullPath);
    }
  }
}

async function main() {
  for (const directory of targetDirectories) {
    const fullPath = path.join(publicDirectory, directory);

    try {
      await walkDirectory(fullPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      console.warn(`Directory not found: ${directory}`);
    }
  }

  for (const imageName of rootImages) {
    const fullPath = path.join(publicDirectory, imageName);

    try {
      await convertImage(fullPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      console.warn(`Image not found: ${imageName}`);
    }
  }

  console.log("\nPublic image optimization completed.");
}

main().catch((error) => {
  console.error("Image optimization failed:", error);
  process.exitCode = 1;
});