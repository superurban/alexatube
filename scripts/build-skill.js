// Generates skill-package/ (skill.json + interaction model) from config/playlists.json and BASE_URL.
import { config } from '../src/config.js';
import { writeSkillPackage } from '../src/skill-model.js';

console.log(`${config.skillOut} written – ${writeSkillPackage()}`);
