import { checkDetails, feelingsOf, platformsFor, toggleFeeling } from '../watch-details';

describe('feelingsOf', () => {
  it('reads an older single reaction', () => {
    expect(feelingsOf('funny')).toEqual(['funny']);
  });

  it('keeps FEELINGS order and drops unknown keys', () => {
    expect(feelingsOf('sad,loved,bogus')).toEqual(['loved', 'sad']);
  });

  it('is empty for nothing', () => {
    expect(feelingsOf(null)).toEqual([]);
    expect(feelingsOf('')).toEqual([]);
  });
});

describe('toggleFeeling', () => {
  it('adds a feeling in FEELINGS order', () => {
    expect(toggleFeeling('sad', 'loved')).toBe('loved,sad');
  });

  it('removes a feeling, and gives null when none is left', () => {
    expect(toggleFeeling('loved,sad', 'loved')).toBe('sad');
    expect(toggleFeeling('sad', 'sad')).toBeNull();
  });

  it('ignores an unknown feeling', () => {
    expect(toggleFeeling(null, 'bogus')).toBeNull();
  });
});

describe('platformsFor', () => {
  it('offers the cinema for movies only', () => {
    expect(platformsFor('movie').some((p) => p.key === 'cinema')).toBe(true);
    expect(platformsFor('episode').some((p) => p.key === 'cinema')).toBe(false);
  });
});

describe('checkDetails', () => {
  it('accepts what the app offers, and clearing', () => {
    expect(() =>
      checkDetails({ reaction: 'loved,sad', platform: 'netflix', company: 'friends', favorite_character: 'Walter White' })
    ).not.toThrow();
    expect(() => checkDetails({ reaction: null, platform: null, company: null, favorite_character: null })).not.toThrow();
  });

  it('rejects unknown or badly ordered values', () => {
    expect(() => checkDetails({ reaction: 'sad,loved' })).toThrow();
    expect(() => checkDetails({ platform: 'vhs' })).toThrow();
    expect(() => checkDetails({ company: 'dog' })).toThrow();
    expect(() => checkDetails({ favorite_character: ' ' })).toThrow();
    expect(() => checkDetails({ favorite_character: 'x'.repeat(101) })).toThrow();
  });
});
