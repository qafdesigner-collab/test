-- House rule: no pig word, picture or emoji anywhere. Replaces any that are already stored in games with a hen.
UPDATE game_activities SET
  title = regexp_replace(regexp_replace(regexp_replace(title, '\mPig(s?)\M', 'Hen\1', 'g'), '\mpig(s?)\M', 'hen\1', 'gi'), '[🐖🐷🐽🐗]', '🐔', 'g'),
  content = regexp_replace(regexp_replace(regexp_replace(content::text, '\mPig(s?)\M', 'Hen\1', 'g'), '\mpig(s?)\M', 'hen\1', 'gi'), '[🐖🐷🐽🐗]', '🐔', 'g')::jsonb
WHERE title ~* '\mpigs?\M' OR content::text ~* '\mpigs?\M' OR content::text ~ '[🐖🐷🐽🐗]' OR title ~ '[🐖🐷🐽🐗]';
