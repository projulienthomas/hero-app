-- Where a library movement's images come from, and what the app must show with them.
-- * movement_image_sources: one row per source of images, with its license and the note shown in the
--   credits screen. attribution_required: the author and the license must be shown with the image.
-- * movements.image_source: the source of the movement's image_paths (null without images).
--   image_author: who made the images, when the license asks to credit them. image_source_url: the
--   source page of this movement's images (the folder at the pinned commit, or the file page).
-- scripts/import-movement-library.js writes these columns. The library movements imported before them
-- all show free-exercise-db photos.
-- The images stay in the public `movement-images` bucket, which already accepts WebP (thumbnails):
-- the illustrations are uploaded as they are published, in WebP.

create table public.movement_image_sources (
  id text primary key,
  name text not null,
  url text not null,
  license text not null,
  license_url text,
  attribution_required boolean not null default false,
  note text
);

comment on table public.movement_image_sources is
  'Sources of the library movement images, with their license (listed in the app''s credits).';

insert into public.movement_image_sources (id, name, url, license, license_url, attribution_required, note)
values
  ('free-exercise-db', 'free-exercise-db', 'https://github.com/yuhonas/free-exercise-db',
   'Unlicense (déclarée par le dépôt)', 'https://unlicense.org', false,
   'Photos reprises du dépôt free-exercise-db. Le dépôt est publié sous Unlicense, mais l''origine des photos n''y est pas documentée.'),
  ('open-exercise-illustrations', 'Open Exercise Illustrations',
   'https://github.com/hitmanrepo/open-exercise-illustrations',
   'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/', false,
   'Illustrations générées par IA et vérifiées à l''œil par leur auteur, sans relecture par un coach ni un professionnel de santé.'),
  ('wikimedia-commons', 'Wikimedia Commons', 'https://commons.wikimedia.org',
   'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/', true,
   'Images publiées sur Wikimedia Commons, reprises sans modification.');

alter table public.movement_image_sources enable row level security;
create policy movement_image_sources_read on public.movement_image_sources
  for select to authenticated using (true);
revoke all on public.movement_image_sources from anon;
revoke insert, update, delete, truncate on public.movement_image_sources from authenticated;

alter table public.movements
  add column image_source text references public.movement_image_sources (id),
  add column image_author text,
  add column image_source_url text;

update public.movements
set image_source = 'free-exercise-db'
where owner_id is null and cardinality(image_paths) > 0;

alter table public.movements
  add constraint movements_images_have_source check (image_source is not null or cardinality(image_paths) = 0);
