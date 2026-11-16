import { generateFixtures } from "../fixtures/e2e/generate";

/** Builds the synthetic fixture documents once before all specs run. */
export default async function globalSetup(): Promise<void> {
  await generateFixtures();
}
