-- Local demo data. Do not run this against a remote database: it holds invented players.
-- Sign in with demo@example.com. Mika, Priya and Rin already liked the demo account.

DELETE FROM users WHERE id LIKE 'seed-%';

INSERT INTO users (id, riot_id, display_name, rank, peak_rank, main_agents, server_region, role, bio, created_at) VALUES
  ('seed-01', 'Mika Seed#EU10', 'Mika', 'Diamond 2', 'Ascendant 1', '["Jett","Raze","Neon"]', 'EU', 'Duelist', 'I entry and call contacts. Looking for a duo most weekday evenings.', datetime('now', '-1 hours')),
  ('seed-02', 'Teo Seed#EU11', 'Teo', 'Diamond 1', 'Diamond 3', '["Omen","Clove"]', 'EU', 'Controller', 'Calm comms, slow defaults. I will smoke anything you ask for.', datetime('now', '-2 hours')),
  ('seed-03', 'Priya Seed#EU12', 'Priya', 'Platinum 3', 'Diamond 1', '["Killjoy","Cypher","Sage"]', 'EU', 'Sentinel', 'I hold flank and make bad jokes. Coffee first, ranked second.', datetime('now', '-3 hours')),
  ('seed-04', 'Jonas Seed#NA13', 'Jonas', 'Gold 2', 'Platinum 1', '["Sova","Fade"]', 'NA', 'Initiator', 'Learning lineups on every map. Happy to review our VODs together.', datetime('now', '-4 hours')),
  ('seed-05', 'Rin Seed#AP14', 'Rin', 'Immortal 1', 'Immortal 3', '["Reyna","Iso"]', 'AP', 'Duelist', 'Late-night queue. I want one steady duo, not a five-stack.', datetime('now', '-5 hours')),
  ('seed-06', 'Callum Seed#EU15', 'Callum', 'Silver 3', 'Gold 1', '["Sage","Brimstone","Phoenix"]', 'EU', 'Flex', 'I fill whatever the team needs. New to the server and looking to meet people.', datetime('now', '-6 hours')),
  ('seed-07', 'Soyeon Seed#KR16', 'Soyeon', 'Radiant', 'Radiant', '["Breach","Tejo","Gekko"]', 'KR', 'Initiator', 'Former scrim IGL. I like people who talk in clutches.', datetime('now', '-7 hours')),
  ('seed-08', 'Diego Seed#LAT17', 'Diego', 'Ascendant 2', 'Immortal 1', '["Viper","Harbor"]', 'LATAM', 'Controller', 'Viper on Icebox is my love language.', datetime('now', '-8 hours')),
  ('seed-09', 'Ana Seed#BR18', 'Ana', 'Platinum 1', 'Platinum 2', '["Deadlock","Vyse"]', 'BR', 'Sentinel', 'Weekend player. I cook during half-time.', datetime('now', '-9 hours')),
  ('seed-10', 'Marcus Seed#NA19', 'Marcus', 'Ascendant 1', 'Ascendant 3', '["Waylay","Yoru"]', 'NA', 'Duelist', 'I flash for you if you trade me.', datetime('now', '-10 hours')),
  ('seed-11', 'Hana Seed#AP20', 'Hana', 'Gold 3', 'Platinum 2', '["Astra"]', 'AP', 'Controller', 'Astra only. Yes, really.', datetime('now', '-11 hours')),
  ('seed-12', 'Leo Seed#EU21', 'Leo', 'Bronze 2', 'Silver 1', '["Phoenix"]', 'EU', 'Duelist', 'Just started this act. Patient duo wanted.', datetime('now', '-12 hours')),
  ('seed-13', 'Nadia Seed#EU22', 'Nadia', 'Immortal 2', 'Immortal 2', '["Chamber","Veto"]', 'EU', 'Sentinel', 'Two games, then dinner. Tell me your crosshair code.', datetime('now', '-13 hours')),
  ('seed-14', 'Owen Seed#NA23', 'Owen', 'Iron 3', 'Bronze 1', '["Sage","Skye"]', 'NA', 'Flex', 'I heal and I apologise.', datetime('now', '-14 hours')),
  ('seed-15', 'Bea Seed#BR24', 'Bea', 'Diamond 3', 'Ascendant 2', '["KAY/O","Skye"]', 'BR', 'Initiator', 'Dog on lap, headset on. Mic is always clear.', datetime('now', '-15 hours')),
  ('seed-16', 'Kenji Seed#AP25', 'Kenji', 'Platinum 2', 'Diamond 2', '["Cypher"]', 'AP', 'Sentinel', 'My trips know where you are.', datetime('now', '-16 hours')),
  ('seed-17', 'Lucia Seed#LAT26', 'Lucia', 'Gold 1', 'Gold 3', '["Raze","Neon"]', 'LATAM', 'Duelist', 'Fast rounds, long conversations.', datetime('now', '-17 hours')),
  ('seed-18', 'Sam Seed#NA27', 'Sam', 'Diamond 1', 'Diamond 1', '["Miks","Omen"]', 'NA', 'Controller', 'Night-shift nurse. I queue at strange hours.', datetime('now', '-18 hours')),
  ('seed-19', 'Yuna Seed#KR28', 'Yuna', 'Ascendant 3', 'Immortal 2', '["Jett","Hush"]', 'KR', 'Duelist', 'Looking for a duo who enjoys retakes.', datetime('now', '-19 hours')),
  ('seed-20', 'Felix Seed#EU29', 'Felix', 'Gold 2', 'Gold 2', '["Gekko"]', 'EU', 'Initiator', 'Gekko main because of the lizards.', datetime('now', '-20 hours')),
  ('seed-21', 'Aisha Seed#EU30', 'Aisha', 'Platinum 2', 'Platinum 3', '["Clove","Fade","Sage"]', 'EU', 'Flex', 'Student in Leeds. Up for ranked or a museum.', datetime('now', '-21 hours')),
  ('seed-22', 'Tomas Seed#LAT31', 'Tomas', 'Silver 1', 'Silver 3', '["Brimstone"]', 'LATAM', 'Controller', 'Three smokes, one plan.', datetime('now', '-22 hours')),
  ('seed-23', 'Grace Seed#NA32', 'Grace', 'Immortal 3', 'Radiant', '["Sova","Breach"]', 'NA', 'Initiator', 'I drone, you follow.', datetime('now', '-23 hours')),
  ('seed-24', 'Ivo Seed#EU33', 'Ivo', 'Ascendant 1', 'Ascendant 1', '["Killjoy","Vyse"]', 'EU', 'Sentinel', 'I lock down site and buy you a Vandal.', datetime('now', '-24 hours')),
  ('seed-25', 'Mei Seed#AP34', 'Mei', 'Diamond 2', 'Diamond 3', '["Reyna"]', 'AP', 'Duelist', 'Aim-train twenty minutes a day.', datetime('now', '-25 hours')),
  ('seed-26', 'Rafael Seed#BR35', 'Rafael', 'Gold 3', 'Platinum 1', '["Harbor","Viper"]', 'BR', 'Controller', 'I surf before work and queue after.', datetime('now', '-26 hours')),
  ('seed-27', 'Zoe Seed#NA36', 'Zoe', 'Platinum 3', 'Platinum 3', '["Iso","Raze"]', 'NA', 'Duelist', 'No tilt, no rage. Good music.', datetime('now', '-27 hours')),
  ('seed-28', 'Minjun Seed#KR37', 'Minjun', 'Diamond 3', 'Ascendant 1', '["Omen","Cypher","Jett"]', 'KR', 'Flex', 'Weeknights after nine.', datetime('now', '-28 hours')),
  ('seed-29', 'Elif Seed#EU38', 'Elif', 'Silver 2', 'Gold 1', '["Sage"]', 'EU', 'Sentinel', 'I wall mid and hope.', datetime('now', '-29 hours')),
  ('seed-30', 'Noah Seed#NA39', 'Noah', 'Bronze 3', 'Silver 2', '["Skye"]', 'NA', 'Initiator', 'Bird first, me second.', datetime('now', '-30 hours')),
  ('seed-31', 'Carla Seed#LAT40', 'Carla', 'Platinum 1', 'Diamond 1', '["Fade","Tejo"]', 'LATAM', 'Initiator', 'I read people and corners.', datetime('now', '-31 hours')),
  ('seed-32', 'Oskar Seed#EU41', 'Oskar', 'Unranked', 'Gold 3', '["Neon"]', 'EU', 'Duelist', 'Back after a year away.', datetime('now', '-32 hours')),
  ('seed-33', 'Lily Seed#AP42', 'Lily', 'Ascendant 2', 'Ascendant 3', '["Clove"]', 'AP', 'Controller', 'I still smoke after I die.', datetime('now', '-33 hours')),
  ('seed-34', 'Bruno Seed#BR43', 'Bruno', 'Immortal 1', 'Immortal 1', '["Yoru","Waylay"]', 'BR', 'Duelist', 'Patient with new players. Not with lag.', datetime('now', '-34 hours')),
  ('seed-35', 'Tess Seed#NA44', 'Tess', 'Gold 1', 'Platinum 2', '["Cypher","Chamber"]', 'NA', 'Sentinel', 'Trail runs, crosswords, one-taps.', datetime('now', '-35 hours')),
  ('seed-36', 'Wei Seed#AP45', 'Wei', 'Radiant', 'Radiant', '["Jett","Omen","Sova"]', 'AP', 'Flex', 'Coach on weekdays. Duo for fun on weekends.', datetime('now', '-36 hours')),
  ('seed-demo', 'Demo Player#DEMO', 'Demo', 'Diamond 1', 'Ascendant 1', '["Sova","Omen"]', 'EU', 'Initiator', 'Local demo account.', datetime('now', '-60 hours'));

INSERT INTO accounts (user_id, email, age_confirmed_at) VALUES
  ('seed-demo', 'demo@example.com', datetime('now'));

INSERT INTO swipes (swiper_id, target_id, direction) VALUES
  ('seed-01', 'seed-demo', 'like'),
  ('seed-03', 'seed-demo', 'like'),
  ('seed-05', 'seed-demo', 'like');
