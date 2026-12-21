-- Pin search_path on the two helpers the security advisor flagged.
alter function mm.clean(text) set search_path = '';
alter function mm.handle_words() set search_path = '';
