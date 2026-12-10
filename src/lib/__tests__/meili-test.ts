import { browseFilter } from '../meili';

describe('browseFilter', () => {
  it('keeps one kind of title', () => {
    expect(browseFilter('tv')).toEqual(['kind = tv']);
    expect(browseFilter('movie', [])).toEqual(['kind = movie']);
  });

  it('leaves out the titles already in the library', () => {
    expect(browseFilter('movie', [27205, 157336])).toEqual(['kind = movie', 'tmdb_id NOT IN [27205, 157336]']);
  });
});
