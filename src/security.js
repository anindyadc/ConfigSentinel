import fs from 'fs-extra';
import chalk from 'chalk';

const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z-_]{35}/, // Google API Key
  /xox[baprs]-[0-9]{12}-[0-9]{12}-[a-zA-Z0-9]{24}/, // Slack Token
  /SG\.[0-9a-zA-Z-_]{22}\.[0-9a-zA-Z-_]{43}/, // SendGrid API Key
  /ey[A-Za-z0-9-_=]+\.ey[A-Za-z0-9-_=]+\.?[A-Za-z0-9-_.+/=]*/, // JWT
  /(password|passwd|secret|key|token|auth)\s*[:=]\s*["'][^"']+["']/i, // Generic secret
];

export async function scanForSecrets(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    const matches = [];

    for (const pattern of SECRET_PATTERNS) {
      const match = content.match(pattern);
      if (match) {
        matches.push({
          pattern: pattern.toString(),
          line: content.substring(0, match.index).split('\n').length,
          snippet: match[0].substring(0, 10) + '...'
        });
      }
    }

    return matches;
  } catch (err) {
    console.error(chalk.red(`Error scanning for secrets: ${err.message}`));
    return [];
  }
}
