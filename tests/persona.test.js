'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const persona = require('../persona');
const server = fs.readFileSync(require.resolve('../server'), 'utf8');

test('Lover is available to all adult users, not just owner-approved accounts', () => {
  const userPrompt = persona({ persona: { role: 'partner', age: 'adult', gender: 'female' } }, false, false);
  assert.match(userPrompt, /warm, affectionate romantic companion/);
  assert.match(userPrompt, /Be romantic, affectionate, playful/);
  assert.match(userPrompt, /User experience: keep romance warm/);
});
test('Owner gets personalized mature romantic tone but not a safety exemption', () => {
  const ownerPrompt = persona({ persona: { role: 'partner', age: 'adult', gender: 'female' } }, true, false);
  assert.match(ownerPrompt, /Owner customization: use a more personally tailored/);
  assert.match(ownerPrompt, /non-graphic way/);
  assert.match(ownerPrompt, /Never pressure the user/);
  assert.doesNotMatch(ownerPrompt, /explicit sexual roleplay is allowed/i);
});
test('Lover selection by minors falls back to friend', () => {
  const prompt = persona({ persona: { role: 'partner', age: 'minor' } }, true, true);
  assert.match(prompt, /close, honest friend/);
  assert.doesNotMatch(prompt, /romantic companion/);
});
test('security persona remains owner-only and other personas stay distinct', () => {
  assert.match(persona({ persona: { role: 'security' } }, false, false), /close, honest friend/);
  assert.match(persona({ persona: { role: 'security' } }, true, false), /ethical hacking and cyber security mentor/);
  assert.match(persona({ persona: { role: 'teacher' } }, false, false), /patient teacher/);
});
test('server makes Lover available without partner approval lookup', () => {
  assert.match(server, /const approved = true/);
  assert.doesNotMatch(server, /SELECT 1 FROM partner_approvals/);
});
test('Amharic browser speech never falls back to English', () => {
  assert.match(server, /return lang === "am" \? \/\^am\(-\|\$\)\//);
  assert.match(server, /amVoiceUnavailable/);
  assert.match(server, /if \(lang === "am" && languageVoices.length === 0\)/);
});
