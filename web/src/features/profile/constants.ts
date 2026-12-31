import ProfileRepository from "./repository";

const dumpFile = "./data/profile.json";

export const profileRepository = new ProfileRepository(dumpFile);
