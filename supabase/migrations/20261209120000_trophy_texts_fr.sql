-- Trophies: their texts in French.
-- * reward_text (the title of a won trophy) was English ("Superb!", "Excellent!"): one French text per
--   tier, with the narrow no-break space (U+202F) French puts before « ! », so the « ! » never ends
--   up alone on a line.
-- * description: « 60 % du poids de corps », with a narrow no-break space before « % », and the one
--   « du poids du corps » written like the others.
-- trophies copies description and reward_text from trophy_definitions when a movement's trophies are
-- created (private.init_trophies), so existing trophies are updated the same way. Ids, levels and
-- thresholds do not change. Safe to run again.

create temporary table trophy_reward_fr (trophy_type public.trophy_type primary key, reward_text text not null)
  on commit drop;
insert into trophy_reward_fr values
  ('silver', 'Bien joué' || chr(8239) || '!'),
  ('gold', 'Beau travail' || chr(8239) || '!'),
  ('platinum', 'Superbe' || chr(8239) || '!'),
  ('diamond', 'Remarquable' || chr(8239) || '!'),
  ('master', 'Impressionnant' || chr(8239) || '!'),
  ('grand master', 'Exceptionnel' || chr(8239) || '!'),
  ('challenger', 'Rien ne t’arrête' || chr(8239) || '!');

update public.trophy_definitions d
set reward_text = f.reward_text
from trophy_reward_fr f
where f.trophy_type = d.trophy_type
  and d.reward_text is distinct from f.reward_text;

update public.trophy_definitions
set description = regexp_replace(replace(description, 'du poids du corps', 'du poids de corps'),
                                 '(\d) ?%', '\1' || chr(8239) || '%', 'g')
where description ~ '\d ?%' or description like '%du poids du corps%';

-- Existing trophies follow their definition (the movement's definition_key and the level)
update public.trophies t
set description = d.description,
    reward_text = d.reward_text
from public.movements m
join public.trophy_definitions d on d.exercise_key = m.definition_key
where m.id = t.movement_id
  and d.level = t.level
  and (t.description is distinct from d.description or t.reward_text is distinct from d.reward_text);
