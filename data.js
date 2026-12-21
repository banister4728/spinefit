/* SpineFit Workout & Reference Data
 * Spine-friendly daily mobility, strength training, and Zone 2 run-walk companion
 */

window.SPINEFIT_DATA = {
  profile: {
    defaultAge: 48,
    defaultRestingHR: 65,
    focusSummary: 'C3–C7 neck & L4–5 lower back'
  },

  weeklySchedule: [
    { day: 1, short: 'Mon', label: 'Gym — Full Body A', type: 'gym', ref: 'A', mins: '50–60 min', note: 'Plus Daily Mobility' },
    { day: 2, short: 'Tue', label: 'Zone 2 Run / Walk', type: 'cardio', ref: 'current', mins: '35–65 min', note: 'Keep conversational pace' },
    { day: 3, short: 'Wed', label: 'Gym — Full Body B', type: 'gym', ref: 'B', mins: '50–60 min', note: 'Plus Daily Mobility' },
    { day: 4, short: 'Thu', label: 'Zone 2 Run / Walk', type: 'cardio', ref: 'current', mins: '35–65 min', note: 'Drop to walk if tingling' },
    { day: 5, short: 'Fri', label: 'Gym — Full Body C', type: 'gym', ref: 'C', mins: '50–60 min', note: 'Plus Daily Mobility' },
    { day: 6, short: 'Sat', label: 'Optional Jog or Walk', type: 'cardio', ref: 'yellow', mins: '30–45 min', note: 'Only if feeling fresh' },
    { day: 0, short: 'Sun', label: 'Full Rest & Reset', type: 'rest', ref: 'daily', mins: '12–15 min', note: 'Daily Mobility only' }
  ],

  mobilityRoutines: {
    daily: {
      id: 'daily',
      title: 'Daily Mobility & Relief',
      subtitle: '9 gentle moves · Standing → Kneeling → Lying · voice-paced',
      exercises: [
        {
          id: 'mob_chin_tuck',
          movekitId: '520',
          name: 'Gentle Chin Tucks',
          region: 'Neck (C3–C7) · Standing / Seated',
          sets: 2,
          duration: 40,
          rest: 10,
          sides: 'single',
          repNote: '8 slow reps · 3s hold, 2s relax',
          cues: [
            'Sit or stand tall with eyes straight ahead.',
            'Gently glide your chin straight backward (subtle double chin), lengthening the back of your neck.',
            'Hold softly for 3 seconds, then relax back to neutral.'
          ],
          avoid: 'Do NOT tip chin downward forcefully or jam your head back.',
          voiceStart: 'Gentle chin tucks. Eight slow reps.',
          pacing: {
            type: 'reps',
            count: 8,
            cycleSec: 5,
            cues: [
              { at: 0, text: 'hold', label: 'TUCK & HOLD' },
              { at: 3, text: 'Relax', label: 'RELAX' }
            ]
          }
        },
        {
          id: 'mob_scap_squeeze',
          movekitId: '523',
          name: 'Shoulder Blade Squeezes',
          region: 'Upper Back · Standing / Seated',
          sets: 2,
          duration: 40,
          rest: 10,
          sides: 'single',
          repNote: '8 slow reps · 3s hold, 2s relax',
          cues: [
            'Drop your shoulders away from your ears first.',
            'Gently draw shoulder blades together and slightly downward (like tucking them into back pockets).',
            'Keep neck long and jaw relaxed.'
          ],
          avoid: 'Do NOT shrug upward toward your ears.',
          voiceStart: 'Shoulder blade squeezes. Drop shoulders down. Eight reps.',
          pacing: {
            type: 'reps',
            count: 8,
            cycleSec: 5,
            cues: [
              { at: 0, text: 'squeeze', label: 'SQUEEZE & HOLD' },
              { at: 3, text: 'Relax', label: 'RELAX' }
            ]
          }
        },
        {
          id: 'mob_wall_angels',
          name: 'Wall Angels / Floor Slides',
          region: 'Posture & Shoulders · Standing',
          sets: 2,
          duration: 56,
          rest: 10,
          sides: 'single',
          repNote: '8 slow controlled reps · 3s up, 1s hold, 3s down',
          cues: [
            'Stand with back against a wall, feet slightly forward, ribs gently tucked.',
            'Lightly slide forearms upward and back down in a comfortable range.',
            'Keep shoulders dropped and neck relaxed against/near the wall.'
          ],
          avoid: 'Do NOT arch your lower back off the wall or jut your chin forward.',
          voiceStart: 'Wall angels. Ribs tucked. Eight slow reps.',
          pacing: {
            type: 'reps',
            count: 8,
            cycleSec: 7,
            cues: [
              { at: 0, text: 'slide up', label: 'SLIDE UP' },
              { at: 3, text: 'Hold', label: 'HOLD' },
              { at: 4, text: 'Lower', label: 'LOWER SLOWLY' }
            ]
          }
        },
        {
          id: 'mob_upper_trap',
          movekitId: '521',
          name: 'Gentle Upper Trap Tilt',
          region: 'Neck (Optional) · Standing / Seated',
          sets: 1,
          duration: 25,
          rest: 15,
          sides: 'both',
          repNote: '25s light hold each side',
          cues: [
            'Sit or stand tall and let the opposite arm hang heavy by your side.',
            'Gently tilt one ear toward the same shoulder using only gravity.',
            'Breathe slowly and keep jaw unclenched.'
          ],
          avoid: 'Do NOT pull your head with your hand. Skip if it causes arm tingling.',
          voiceStart: 'Optional gentle neck tilt. Do not pull on your head.',
          pacing: {
            type: 'hold',
            midText: 'Halfway. Keep opposite arm heavy.'
          }
        },
        {
          id: 'mob_cat_camel',
          movekitId: '580',
          name: 'Cat-Camel (Mid-Range)',
          region: 'Whole Spine · All-Fours',
          sets: 1,
          duration: 64,
          rest: 12,
          sides: 'single',
          repNote: '8 smooth cycles · 4s arch, 4s round',
          cues: [
            'Move down to the mat on hands and knees (pad knees if needed), hands under shoulders.',
            'Move gently through the middle of the arch and round with slow breaths.',
            'Think motion and lubrication, not stretching to the limit.'
          ],
          avoid: 'Do NOT force extreme end-range arching or deep rounding.',
          voiceStart: 'Down to the mat for gentle cat-camel. Mid-range only. Eight slow cycles.',
          pacing: {
            type: 'reps',
            count: 8,
            cycleSec: 8,
            cues: [
              { at: 0, text: 'gentle arch', label: 'GENTLE ARCH' },
              { at: 4, text: 'Gentle round', label: 'GENTLE ROUND' }
            ]
          }
        },
        {
          id: 'mob_hip_flexor',
          movekitId: '482',
          name: 'Half-Kneeling Hip Flexor Stretch',
          region: 'Hips (L4–5 Relief) · Kneeling',
          sets: 2,
          duration: 35,
          rest: 12,
          sides: 'both',
          repNote: '35s hold each side',
          cues: [
            'Kneel on a soft pad with front foot flat.',
            'Gently tuck your tailbone under (lightly squeeze back glute).',
            'Shift weight forward a few centimetres until you feel a mild front-hip stretch.'
          ],
          avoid: 'Do NOT arch your lower back to fake a deeper stretch.',
          voiceStart: 'Hip flexor stretch. Tuck tailbone slightly, squeeze back glute.',
          pacing: {
            type: 'hold',
            midText: 'Halfway. Keep tailbone tucked.'
          }
        },
        {
          id: 'mob_open_book',
          movekitId: '505',
          name: 'Side-Lying Open Books',
          region: 'Thoracic Spine · Side-Lying',
          sets: 1,
          duration: 42,
          rest: 12,
          sides: 'both',
          repNote: '6 slow reps each side · 4s open, 3s return',
          cues: [
            'Lie on your side, knees bent and stacked (pillow between knees optional).',
            'Keep knees glued together so your lower back stays quiet.',
            'Open top arm smoothly toward the floor behind you, eyes following your hand.'
          ],
          avoid: 'Do NOT let the top knee lift and twist L4–5.',
          voiceStart: 'Roll onto your side for open books. Keep knees stacked. Six slow reps.',
          pacing: {
            type: 'reps',
            count: 6,
            cycleSec: 7,
            cues: [
              { at: 0, text: 'open', label: 'OPEN & ROTATE' },
              { at: 4, text: 'Return', label: 'RETURN' }
            ]
          }
        },
        {
          id: 'mob_fig4',
          name: 'Lying Figure-4 Glute Stretch',
          region: 'Glutes & Hips · On Back',
          sets: 2,
          duration: 35,
          rest: 12,
          sides: 'both',
          repNote: '35s hold each side',
          cues: [
            'Roll onto your back, cross one ankle over the opposite knee.',
            'Gently draw the bottom thigh toward you until you feel a calm glute stretch.',
            'Keep head supported on a thin pillow if your chin tips up.'
          ],
          avoid: 'Keep your tailbone resting on the floor — do NOT curl your lower back up.',
          voiceStart: 'Onto your back for figure-4 glute stretch. Keep tailbone down on the floor.',
          pacing: {
            type: 'hold',
            midText: 'Halfway. Relax your shoulders and breathe.'
          }
        },
        {
          id: 'mob_hamstring',
          movekitId: '649',
          name: 'Supine Active Hamstring Stretch',
          region: 'Hamstrings (No Strap) · On Back',
          sets: 2,
          duration: 30,
          rest: 0,
          sides: 'both',
          repNote: '30s gentle hold each side',
          cues: [
            'Stay flat on your back (head on floor or thin pillow) to protect L4–5.',
            'Interlace hands behind the back of your thigh (not behind knee or calf), thigh near 90°.',
            'Slowly straighten your lower leg toward the ceiling until you feel a mild 2–3/10 hamstring stretch.',
            'Keep tailbone resting down and shoulders relaxed.'
          ],
          avoid: 'Stop IMMEDIATELY before any tingling down your shin or ankle, and don’t lift your head/neck off the mat.',
          voiceStart: 'Stay on your back for supine active hamstring stretch. Hands behind thigh, mild stretch only.',
          pacing: {
            type: 'hold',
            midText: 'Halfway. Keep tailbone down and neck relaxed.'
          }
        }
      ]
    },
    desk: {
      id: 'desk',
      title: '2-Min Desk Reset',
      subtitle: 'Quick voice-paced neck & shoulder relief',
      exercises: [
        {
          id: 'desk_chin',
          movekitId: '520',
          name: 'Standing Chin Tucks',
          region: 'Neck',
          sets: 1,
          duration: 30,
          rest: 5,
          sides: 'single',
          repNote: '6 slow reps · 3s hold, 2s relax',
          cues: ['Stand up tall.', 'Glide chin straight back for 3 seconds, relax, repeat.'],
          avoid: 'Keep eyes level — do not tilt head down.',
          voiceStart: 'Stand tall. Six gentle chin tucks.',
          pacing: {
            type: 'reps',
            count: 6,
            cycleSec: 5,
            cues: [
              { at: 0, text: 'hold', label: 'TUCK & HOLD' },
              { at: 3, text: 'Relax', label: 'RELAX' }
            ]
          }
        },
        {
          id: 'desk_rolls',
          name: 'Slow Backward Shoulder Rolls',
          region: 'Shoulders',
          sets: 1,
          duration: 32,
          rest: 5,
          sides: 'single',
          repNote: '8 slow circles backward',
          cues: ['Draw big calm circles up, back, and all the way down.', 'Let shoulder blades slide down your back.'],
          avoid: 'Keep neck loose and jaw unclenched.',
          voiceStart: 'Eight slow backward shoulder rolls.',
          pacing: {
            type: 'reps',
            count: 8,
            cycleSec: 4,
            cues: [
              { at: 0, text: 'roll back', label: 'ROLL BACK' }
            ]
          }
        },
        {
          id: 'desk_breathe',
          name: 'Shoulder-Drop Breathing',
          region: 'Reset',
          sets: 1,
          duration: 45,
          rest: 0,
          sides: 'single',
          repNote: '5 slow nasal breaths (4s in, 5s out)',
          cues: ['Inhale softly through your nose for 4 seconds.', 'Exhale slowly for 5 seconds and let shoulders melt downward.'],
          avoid: 'Do not shrug your chest up when inhaling.',
          voiceStart: 'Five slow nasal breaths. Drop shoulders on every exhale.',
          pacing: {
            type: 'reps',
            count: 5,
            cycleSec: 9,
            unit: 'Breath',
            cues: [
              { at: 0, text: 'inhale', label: 'INHALE SLOWLY' },
              { at: 4, text: 'Exhale, drop shoulders', label: 'EXHALE & DROP' }
            ]
          }
        }
      ]
    },
    warmup: {
      id: 'warmup',
      title: 'Home Warm-Up + Jog to Gym',
      subtitle: 'Standing → Mat at home · then 5-min slow jog to gym',
      exercises: [
        {
          id: 'wu_band',
          name: 'Light Band Pull-Aparts',
          region: 'Upper Back · Standing (At Home)',
          sets: 1,
          duration: 40,
          rest: 12,
          sides: 'single',
          repNote: '10 light reps · 4s each',
          cues: [
            'Hands shoulder height, squeeze shoulder blades together and slightly down.',
            'Keep neck long and jaw relaxed.'
          ],
          avoid: 'Avoid shrugging upward toward your ears.',
          voiceStart: 'Start at home with ten light band pull-aparts. Shoulders down, neck long.',
          pacing: {
            type: 'reps',
            count: 10,
            cycleSec: 4,
            cues: [
              { at: 0, text: 'pull', label: 'PULL APART' },
              { at: 2, text: 'Return', label: 'RETURN' }
            ]
          }
        },
        {
          id: 'wu_cat_camel',
          movekitId: '580',
          name: 'Gentle Cat-Camel',
          region: 'Spine · All-Fours',
          sets: 1,
          duration: 48,
          rest: 10,
          sides: 'single',
          repNote: '6 slow cycles · 4s arch, 4s round',
          cues: [
            'Down to the mat on hands and knees; smooth mid-range curve only.',
            'Move with calm, steady breaths.'
          ],
          avoid: 'No forced end-range arching or deep rounding.',
          voiceStart: 'Down to the mat for six gentle cat-camels.',
          pacing: {
            type: 'reps',
            count: 6,
            cycleSec: 8,
            cues: [
              { at: 0, text: 'gentle arch', label: 'GENTLE ARCH' },
              { at: 4, text: 'Gentle round', label: 'GENTLE ROUND' }
            ]
          }
        },
        {
          id: 'wu_open_book',
          movekitId: '505',
          name: 'Open Books (Thoracic)',
          region: 'Upper Back · Side-Lying',
          sets: 1,
          duration: 30,
          rest: 10,
          sides: 'both',
          repNote: '6 slow reps/side · 5s each',
          cues: [
            'Roll onto your side with knees bent and stacked together.',
            'Rotate only the upper back; keep lower back quiet.'
          ],
          avoid: 'Do NOT let top knee lift and twist L4–5.',
          voiceStart: 'Roll onto your side. Six open books per side.',
          pacing: {
            type: 'reps',
            count: 6,
            cycleSec: 5,
            cues: [
              { at: 0, text: 'open', label: 'OPEN' },
              { at: 2.8, text: 'Return', label: 'RETURN' }
            ]
          }
        },
        {
          id: 'wu_bridge',
          movekitId: '280',
          name: 'Bodyweight Glute Bridges',
          region: 'Glutes · On Back',
          sets: 1,
          duration: 40,
          rest: 15,
          sides: 'single',
          repNote: '10 controlled reps · 4s each',
          cues: [
            'Roll onto your back; drive through heels, squeeze glutes to a straight line.',
            'Exhale softly at the top.'
          ],
          avoid: 'Do NOT hyperextend lower back at the top.',
          voiceStart: 'Onto your back for ten glute bridges. Stop at a straight line.',
          pacing: {
            type: 'reps',
            count: 10,
            cycleSec: 4,
            cues: [
              { at: 0, text: 'lift', label: 'LIFT & SQUEEZE' },
              { at: 2, text: 'Lower', label: 'LOWER SLOWLY' }
            ]
          }
        },
        {
          id: 'wu_walk',
          name: 'Slow Jog to Gym',
          region: 'Cardio Primer · Outdoors',
          sets: 1,
          duration: 300,
          rest: 0,
          sides: 'single',
          noFullCountdown: true,
          repNote: '5 min easy Zone 2 jog',
          cues: [
            'Short, soft steps — tall relaxed posture, eyes looking ahead.',
            'Conversational pace just to warm up before lifting.'
          ],
          avoid: 'Switch to a brisk walk right away if your right shin/ankle tingles.',
          voiceStart: 'Head out for an easy five-minute slow jog to the gym. Short, soft steps.',
          pacing: {
            type: 'hold',
            midText: 'Halfway. About two and a half minutes to the gym.'
          }
        }
      ]
    }
  },

  gymDays: {
    A: {
      id: 'A',
      title: 'Full Body A',
      subtitle: 'Leg Press · Row · Machine Press · Core Stability',
      rpeTarget: 'RPE 6–7 (leave 3–4 reps in tank)',
      exercises: [
        {
          id: 'a_leg_press',
          movekitId: '312',
          name: 'Leg Press',
          detail: 'Feet mid–high on pad',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 90,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Place feet shoulder-width, mid-to-high on the footplate.',
            'Lower smoothly and STOP before your tailbone curls off the seat pad.',
            'Rest head lightly on pad; keep neck neutral and jaw relaxed.',
            'Exhale smoothly as you press — avoid straining/holding breath.'
          ],
          avoid: 'Do NOT let pelvis tuck under ("butt wink") — that rounds L4–5 under load.'
        },
        {
          id: 'a_cs_row',
          movekitId: '245',
          name: 'Chest-Supported Row',
          detail: 'Machine or DB on incline bench',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Let the chest pad fully support your torso so L4–5 rests.',
            'Keep gaze forward/slightly down in line with spine (long neck).',
            'Pull elbows back toward ribs; pause 1 second squeezing shoulder blades.',
            'Lower smoothly for 2–3 seconds.'
          ],
          avoid: 'Do NOT shrug shoulders toward ears or crane neck up.'
        },
        {
          id: 'a_machine_chest_press',
          movekitId: '180',
          name: 'Machine Chest Press',
          detail: 'Flat or slight incline · handles at mid-chest',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Adjust seat so handles line up with mid-chest (not collarbone/neck).',
            'Keep back of head resting lightly against the pad throughout.',
            'Shoulders relaxed back and down — elbows angled slightly below shoulders.',
            'Smooth press, controlled 2–3s return; exhale steadily.'
          ],
          avoid: 'Avoid shrugging shoulders up or arching your lower back on the last reps.'
        },
        {
          id: 'a_leg_curl',
          movekitId: '306',
          name: 'Seated or Lying Leg Curl',
          detail: 'Machine',
          sets: 3,
          repRange: '12',
          repMin: 12,
          repMax: 12,
          defaultRest: 60,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Align knee joint with the machine pivot point.',
            'Keep hips anchored into the seat/pad throughout.',
            'Control the return for 2–3 seconds.'
          ],
          avoid: 'Stop before your hips lift off the pad.'
        },
        {
          id: 'a_pallof',
          movekitId: '446',
          name: 'Cable Pallof Press',
          detail: 'Anti-rotation core',
          sets: 3,
          repRange: '10 / side',
          repMin: 10,
          repMax: 10,
          defaultRest: 60,
          rpe: '6–7',
          defaultWeight: '',
          timed: { duration: 25, sides: 'both', label: '10 slow presses / side (~25s)' },
          cues: [
            'Stand sideways to cable set at chest height; soft knees, tall spine.',
            'Press handle straight out in front of chest; hold 1–2s resisting the twist.',
            'Bring smoothly back to sternum. Long neck, shoulders down.'
          ],
          avoid: 'Do NOT twist torso or hips toward the cable stack.'
        },
        {
          id: 'a_bird_dog',
          movekitId: '228',
          name: 'Bird Dog',
          detail: '3-sec hold per rep',
          sets: 2,
          repRange: '8 / side',
          repMin: 8,
          repMax: 8,
          defaultRest: 45,
          rpe: '6',
          defaultWeight: 'BW',
          timed: { duration: 30, sides: 'both', label: '8 reps × 3s hold (~30s/side)' },
          cues: [
            'Hands under shoulders, knees under hips; light abdominal brace.',
            'Reach opposite arm & leg LONG (not high!) — imagine balancing a cup on your lower back.',
            'Hold 3 seconds, return cleanly, keep eyes looking down between hands.'
          ],
          avoid: 'Do NOT lift leg too high and sag/arch L4–5, and don’t look up.'
        }
      ]
    },
    B: {
      id: 'B',
      title: 'Full Body B',
      subtitle: 'Split Squat · Lat Pulldown · Incline Press · Side Plank',
      rpeTarget: 'RPE 6–7 (leave 3–4 reps in tank)',
      exercises: [
        {
          id: 'b_rev_lunge',
          movekitId: '53',
          name: 'Supported Reverse Lunge',
          detail: 'Or Split Squat · hold rack/bench or DBs',
          sets: 3,
          repRange: '8–10 / leg',
          repMin: 8,
          repMax: 10,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Start light (even bodyweight + hand support on a rack at first).',
            'Step back softly, keep torso tall and gently braced.',
            'Drive through the full front foot to return smoothly.',
            'Notice right-side comfort — keep range smooth and pain-free.'
          ],
          avoid: 'Do NOT slam the back knee down or tip chest forward into rounding.'
        },
        {
          id: 'b_lat_pd',
          movekitId: '303',
          name: 'Lat Pulldown',
          detail: 'Neutral / V-grip to upper chest',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Secure thigh pad snugly; sit tall with very slight ~10° lean back.',
            'Lead the pull by drawing shoulder blades down first, then elbows to sides.',
            'Pull bar/handle to the FRONT (upper chest) with chin lightly tucked.'
          ],
          avoid: 'NEVER pull behind the neck or jut your chin forward.'
        },
        {
          id: 'b_incline_machine_press',
          movekitId: '292',
          name: 'Incline Machine Chest Press',
          detail: 'Seated supported · neck-friendly angle',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Set seat so handles start near upper chest (not above shoulders).',
            'Keep head and upper back resting steadily against the pad.',
            'Ribs stay calm over hips; keep shoulders dropped down away from ears.',
            'Press smoothly forward-and-up with a controlled 2–3s return.'
          ],
          avoid: 'Avoid arching L3–5 off the pad or craning your chin forward/up.'
        },
        {
          id: 'b_hip_thrust',
          movekitId: '311',
          name: 'Glute Bridge / Hip Thrust',
          detail: 'Bench or machine',
          sets: 3,
          repRange: '12',
          repMin: 12,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Tuck chin gently forward (eyes looking ahead, NOT up at ceiling).',
            'Drive through heels and squeeze glutes at the top.',
            'STOP at a straight shoulder–hip–knee line.'
          ],
          avoid: 'Do NOT push hips past neutral and arch L3–5.'
        },
        {
          id: 'b_face_pull',
          movekitId: '76',
          name: 'Cable Face Pull',
          detail: 'Light rope attachment',
          sets: 3,
          repRange: '12–15',
          repMin: 12,
          repMax: 15,
          defaultRest: 60,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Set cable around upper-chest/eye height.',
            'Pull rope toward forehead, thumbs rotating back behind ears.',
            'Use a light weight — focus on rear shoulders and middle/lower traps.'
          ],
          avoid: 'Do NOT arch low back or shrug traps toward ears.'
        },
        {
          id: 'b_side_plank',
          movekitId: '144',
          name: 'Side Plank',
          detail: 'Knees bent first → straight legs later',
          sets: 3,
          repRange: '20–30s / side',
          repMin: 20,
          repMax: 30,
          defaultRest: 45,
          rpe: '6–7',
          defaultWeight: 'BW',
          timed: { duration: 25, sides: 'both', label: '25s hold each side' },
          cues: [
            'Elbow directly beneath shoulder; push floor away so shoulder stays packed.',
            'Lift hips into a straight line from ear to knee/ankle.',
            'Keep neck aligned with torso (don’t let head droop downward).'
          ],
          avoid: 'Stop the hold as soon as hips begin sagging or neck strains.'
        }
      ]
    },
    C: {
      id: 'C',
      title: 'Full Body C',
      subtitle: 'Leg Extension · Cable Row · Pull-Through · Dead Bug · Carry',
      rpeTarget: 'RPE 6–7 (leave 3–4 reps in tank)',
      exercises: [
        {
          id: 'c_leg_ext',
          movekitId: '183',
          name: 'Leg Extension Machine',
          detail: 'Zero spine load · controlled tempo',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 60,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Align knee joint with the machine pivot axis; ankle pad rests right above the foot.',
            'Keep hips and lower back anchored smoothly against the backrest.',
            'Extend smoothly to a comfortable straight knee, pause briefly, lower for 2–3 seconds.',
            'Rest head lightly / keep neck neutral — hands relax lightly on side handles.'
          ],
          avoid: 'Avoid yanking up with momentum or letting hips lift off the seat pad.'
        },
        {
          id: 'c_cable_row',
          movekitId: '191',
          name: 'Seated Cable Row',
          detail: 'Neutral narrow/medium grip',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Sit upright like a tall pillar; keep knees softly bent.',
            'Pull handle to lower ribs while drawing shoulder blades back and down.',
            'Torso stays completely still — zero rocking!'
          ],
          avoid: 'Do NOT lean forward to round L4–5 or whip backwards with momentum.'
        },
        {
          id: 'c_chest_press',
          movekitId: '67',
          name: 'Seated Cable Chest Press',
          detail: 'Light–moderate · core bracing',
          sets: 3,
          repRange: '10–12',
          repMin: 10,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Set cables at mid-chest height; sit upright or stand staggered with gentle brace.',
            'Keep shoulders down and back of head aligned straight over torso.',
            'Smooth press, controlled 2–3s return without letting shoulders roll forward.'
          ],
          avoid: 'Avoid jutting chin forward or arching lower back on the last reps.'
        },
        {
          id: 'c_pull_through',
          movekitId: '238',
          name: 'Cable Pull-Through',
          detail: 'Pure hip hinge (low shear)',
          sets: 3,
          repRange: '12',
          repMin: 12,
          repMax: 12,
          defaultRest: 75,
          rpe: '6–7',
          defaultWeight: '',
          cues: [
            'Face away from low cable, rope held straight between legs.',
            'Push hips straight BACK like closing a car door with your glutes; keep torso rigid/flat.',
            'Drive hips forward to stand tall, squeeze glutes lightly at top.'
          ],
          avoid: 'Do NOT bend at the waist or over-arch backwards at the top.'
        },
        {
          id: 'c_calf_raise',
          movekitId: '581',
          name: 'Leg-Press Calf Raise',
          detail: 'Or BW single-leg calf raise',
          sets: 3,
          repRange: '12–15',
          repMin: 12,
          repMax: 15,
          defaultRest: 60,
          rpe: '7',
          defaultWeight: '',
          cues: [
            'Balls of feet on lower edge of leg press pad, knees slightly soft (not hyper-locked).',
            'Slow 2-sec lower into mild stretch, smooth press onto toes.',
            'Builds ankle & calf resilience for jogging with zero spine compression.'
          ],
          avoid: 'Never use heavy standing shoulder-pad calf raise machines.'
        },
        {
          id: 'c_dead_bug',
          movekitId: '255',
          name: 'Dead Bug',
          detail: 'Anti-extension core',
          sets: 3,
          repRange: '6–8 / side',
          repMin: 6,
          repMax: 8,
          defaultRest: 45,
          rpe: '6',
          defaultWeight: 'BW',
          timed: { duration: 40, sides: 'single', label: '6–8 slow alternating reps/side' },
          cues: [
            'Lie on back (small pillow under head if chin tilts up). Arms up, knees bent 90°.',
            'Gently keep neutral lower back stable (don’t let it pop upward).',
            'Exhale slowly while extending opposite arm and heel toward the floor.'
          ],
          avoid: 'Only extend as far as your lower back stays calm and anchored.'
        },
        {
          id: 'c_suitcase',
          movekitId: '472',
          name: 'Suitcase Carry',
          detail: '1 moderate DB · tall walk',
          sets: 2,
          repRange: '30–40m / side',
          repMin: 30,
          repMax: 40,
          defaultRest: 60,
          rpe: '6–7',
          defaultWeight: '',
          timed: { duration: 40, sides: 'both', label: '~40s walk each side' },
          cues: [
            'Hold one dumbbell at your side like a heavy suitcase.',
            'Walk slowly and tall — keep both shoulders completely level.',
            'Keep neck long, eyes forward ~15m, gentle core brace.'
          ],
          avoid: 'Do NOT lean sideways away from the weight or shrug the shoulder.'
        }
      ]
    }
  },

  cardioPlans: [
    {
      id: 'w1_2',
      phase: 'p1',
      label: 'Weeks 1–2',
      shortLabel: 'Wks 1–2',
      title: 'Gentle Return (1 min / 2 min)',
      summary: '9× (1m easy jog / 2m brisk walk) · 35 min (9m jog)',
      segments: buildIntervals(300, 9, 60, 120, 300)
    },
    {
      id: 'w3_4',
      phase: 'p1',
      label: 'Weeks 3–4',
      shortLabel: 'Wks 3–4',
      title: 'Building Rhythm (2 min / 1.5 min)',
      summary: '9× (2m easy jog / 1.5m brisk walk) · 40 min (18m jog)',
      segments: buildIntervals(300, 9, 120, 90, 300)
    },
    {
      id: 'w5_6',
      phase: 'p1',
      label: 'Weeks 5–6',
      shortLabel: 'Wks 5–6',
      title: 'Steady Base (3.5 min / 1 min)',
      summary: '8× (3.5m easy jog / 1m walk) · 45 min (28m jog)',
      segments: buildIntervals(300, 8, 210, 60, 300)
    },
    {
      id: 'w7_8',
      phase: 'p1',
      label: 'Weeks 7–8',
      shortLabel: 'Wks 7–8',
      title: 'Longer Strides (6 min / 1 min)',
      summary: '5× (6m easy jog / 1m walk) · 44 min (30m jog)',
      segments: buildIntervals(300, 5, 360, 60, 300)
    },
    {
      id: 'continuous',
      phase: 'p2',
      label: 'Week 9',
      shortLabel: 'Wk 9 · 5K',
      title: '30-Min Continuous (~4.5–5K)',
      summary: '5m WU · 30m easy jog · 5m CD · 40 min (also midweek run)',
      segments: buildContinuous(300, 1800, 300, 'Short soft steps, full-sentence talk test, eyes ahead. Also use this for midweek easy runs in Wks 10–16.')
    },
    {
      id: 'w10',
      phase: 'p2',
      label: 'Week 10',
      shortLabel: 'Wk 10',
      title: '35-Min Long Run (~5.5K)',
      summary: '5m WU · 35m easy jog · 5m CD · 45 min',
      segments: buildContinuous(300, 2100, 300, 'Hold Zone 2 comfortably. Keep midweek run(s) at 30 min (Week 9).')
    },
    {
      id: 'w11',
      phase: 'p2',
      label: 'Week 11',
      shortLabel: 'Wk 11',
      title: '40-Min Long Run (~6–6.5K)',
      summary: '5m WU · 40m easy jog · 5m CD · 50 min',
      segments: buildContinuous(300, 2400, 300, 'Relaxed shoulders, light cadence. Optional 30–60s walk break at 20 min to unload L4–5.')
    },
    {
      id: 'w12',
      phase: 'p2',
      label: 'Week 12',
      shortLabel: 'Wk 12',
      title: '46-Min Long Run (~7–7.5K)',
      summary: '5m WU · 46m easy jog · 5m CD · 56 min',
      segments: buildContinuous(300, 2760, 300, 'Stay patient early so cardiac drift stays small late. Optional 60s walk break halfway.')
    },
    {
      id: 'w13',
      phase: 'p2',
      label: 'Week 13 (Cutback)',
      shortLabel: 'Wk 13 ↻',
      title: '35-Min Recovery Week (~5.5K)',
      summary: '5m WU · 35m easy jog · 5m CD · 45 min (deload)',
      segments: buildContinuous(300, 2100, 300, 'Intentional recovery week — lets tendons and L4–5 absorb your mileage before pushing to 10K.')
    },
    {
      id: 'w14',
      phase: 'p2',
      label: 'Week 14',
      shortLabel: 'Wk 14',
      title: '52-Min Long Run (~8K)',
      summary: '5m WU · 52m easy jog · 5m CD · 62 min',
      segments: buildContinuous(300, 3120, 300, 'Sip water if warm. Optional 60s walk break every 15–20 min to decompress lower back.')
    },
    {
      id: 'w15',
      phase: 'p2',
      label: 'Week 15',
      shortLabel: 'Wk 15',
      title: '58-Min Long Run (~9K)',
      summary: '5m WU · 58m easy jog · 5m CD · 68 min',
      segments: buildContinuous(300, 3480, 300, 'Final peak build! Keep pace gentle, full-sentence talk test, watch Garmin HR for late drift.')
    },
    {
      id: 'w16',
      phase: 'p2',
      label: 'Week 16 (10K)',
      shortLabel: 'Wk 16 🏆',
      title: '65-Min 10K Goal Run (~10K)',
      summary: '5m WU · 65m easy jog · 5m CD · 75 min',
      segments: buildContinuous(300, 3900, 300, '10K goal run! Short soft steps in Zone 2 — finish at 65 min or when Garmin hits 10.0 km.')
    },
    {
      id: 'yellow',
      phase: 'swap',
      label: 'Yellow-Flag Swap',
      shortLabel: 'Yellow Swap',
      title: 'Low-Impact Zone 2 Walk / Bike',
      summary: '5m easy · 30m steady incline walk / elliptical · 5m cool-down · 40 min',
      segments: [
        { phase: 'warmup', label: 'Easy Start', duration: 300, cue: 'Keep handlebars high if cycling so neck stays neutral.' },
        { phase: 'walk', label: 'Steady Zone 2 Effort', duration: 1800, cue: 'Zero impact on L4–5. Conversational breathing.' },
        { phase: 'cooldown', label: 'Easy Cool-Down', duration: 300, cue: 'Slow down smoothly and check how lower back feels.' }
      ]
    }
  ],

  cardioProgression: {
    structure: 'Run 2–3×/week. In Weeks 10–16, keep 1–2 midweek runs at Week 9 (30 min easy) and use the current week for your 1 weekly Long Run. Always take Week 13 cutback.',
    fastTrack: [
      '100% Green + 24h Rule: Zero right shin/ankle tingling during the run AND next-morning neck/back stiffness ≤ 2/10.',
      'Garmin HR stays in Zone 2 cleanly: Little/no high-HR alerts and < 8 bpm cardiac drift from first half to second half.',
      'Easy Talk Test (RPE ≤ 4/10): You finish feeling you could comfortably do another 10–15 minutes.',
      'Minimum 2 clean runs at current step: Never skip a step — you can shorten Wks 1–8 from 2 weeks/step to 1 week/step, and keep Wks 10–16 capped at +5–7 min/week.'
    ],
    holdOrBack: 'Repeat the current week if you get a Yellow check-in (3–4/10 stiffness), late HR drift >10 bpm above Zone 2, or missed >7 days. Switch to Yellow-Flag Swap immediately for any Red shin/ankle tingling.'
  },

  jogTips: [
    'Short, light cadence beats long heavy heel strikes (less L4–5 impact).',
    'Look 10–15 m ahead — avoid constantly looking down at your watch/phone.',
    'Favor treadmill, track, or park paths over hard concrete early on.',
    'If right shin/ankle starts tingling, switch to an easy walk immediately.'
  ],

  safety: {
    traffic: [
      {
        level: 'green',
        title: 'GREEN — Good to Continue',
        desc: 'Mild muscle effort or light stiffness that warms up and feels looser afterward. Any discomfort ≤ 2/10 and settles within 24h.'
      },
      {
        level: 'yellow',
        title: 'YELLOW — Modify / Scale Back',
        desc: 'Ache rises to 3–4/10, feels pinchy, or lingers into the next morning. Lower weight, shorten range, or swap jog for low-impact walk/bike.'
      },
      {
        level: 'red',
        title: 'RED — Stop That Move',
        desc: 'Tingling, numbness, or zinging pain spreading further DOWN your right shin/ankle (or into either arm). Stop that exercise immediately.'
      }
    ],
    skipNeck: [
      'Behind-the-neck presses & pulldowns',
      'Upright rows & heavy shrugs',
      'Forceful neck circles or hand-pulled stretches',
      'Looking sharply upward during squats, rows, or bridges'
    ],
    skipBack: [
      'Crunches, sit-ups, Russian twists & torso-rotation machines',
      'Heavy barbell back squats & conventional floor deadlifts',
      'Bent-over barbell rows under fatigue',
      'Standing calf-raise machines with heavy shoulder pads'
    ],
    redFlags: 'Seek prompt medical review for any new weakness (foot drop/tripping, hand clumsiness), groin/saddle numbness, or sudden bladder/bowel changes.'
  }
};

function buildIntervals(warmupSec, rounds, jogSec, walkSec, cooldownSec) {
  const segs = [
    { phase: 'warmup', label: 'Brisk Walk Warm-Up', duration: warmupSec, cue: 'Tall posture, relaxed shoulders, warm up hips & ankles.' }
  ];
  for (let i = 1; i <= rounds; i++) {
    segs.push({
      phase: 'jog',
      label: `Easy Jog (${i}/${rounds})`,
      duration: jogSec,
      round: i,
      rounds,
      cue: 'Short soft steps, eyes 10–15 m ahead, full-sentence talk test.'
    });
    if (walkSec > 0 && i < rounds) {
      segs.push({
        phase: 'walk',
        label: `Brisk Walk (${i}/${rounds})`,
        duration: walkSec,
        round: i,
        rounds,
        cue: 'Shake shoulders loose, nasal breathing, check right shin/ankle.'
      });
    }
  }
  segs.push({
    phase: 'cooldown',
    label: 'Easy Walk Cool-Down',
    duration: cooldownSec,
    cue: 'Bring heart rate down smoothly; nice work!'
  });
  return segs;
}

function buildContinuous(warmupSec, jogSec, cooldownSec, jogCue) {
  return [
    { phase: 'warmup', label: 'Brisk Walk Warm-Up', duration: warmupSec, cue: 'Tall posture, easy pace, wake up hips & ankles.' },
    { phase: 'jog', label: 'Easy Zone 2 Jog', duration: jogSec, cue: jogCue || 'Short soft steps, full-sentence talk test, eyes ahead.' },
    { phase: 'cooldown', label: 'Easy Walk Cool-Down', duration: cooldownSec, cue: 'Drop heart rate gently; relaxed breathing.' }
  ];
}
