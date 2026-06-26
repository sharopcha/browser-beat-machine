import 'package:flutter/material.dart';
import 'widgets/push_button.dart';
import 'widgets/rotary_knob.dart';
import 'widgets/pad_grid.dart';
import 'widgets/display_screen.dart';

class PushDevice extends StatelessWidget {
  const PushDevice({Key? key}) : super(key: key);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF111111),
      body: SafeArea(
        child: Center(
          child: FittedBox(
            fit: BoxFit.contain,
            child: Container(
              width: 1200,
              height: 850,
              padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF1A1A1A),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFF333333)),
            ),
            child: Column(
              children: [
                // Top Row: Encoders
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: List.generate(8, (i) => const RotaryKnob()),
                ),
                const SizedBox(height: 16),
                
                // Upper Function Row
                Row(
                  children: [
                    const PushButton(icon: Icons.description_outlined),
                    const PushButton(icon: Icons.settings_outlined),
                    const PushButton(icon: Icons.lightbulb_outline),
                    const PushButton(icon: Icons.person_outline),
                    const Spacer(),
                    ...List.generate(8, (i) => const PushButton(isWide: true, width: 50, height: 16)),
                    const Spacer(),
                    const PushButton(icon: Icons.adjust),
                    const PushButton(icon: Icons.tune),
                    const PushButton(icon: Icons.view_agenda_outlined),
                    const PushButton(icon: Icons.grid_view),
                  ],
                ),
                const SizedBox(height: 8),

                // Display Row
                Row(
                  children: [
                    const SizedBox(width: 16),
                    const RotaryKnob(size: 60),
                    const SizedBox(width: 16),
                    const Column(
                      children: [
                        PushButton(label: 'Undo'),
                        PushButton(label: 'Save'),
                      ],
                    ),
                    const Expanded(child: DisplayScreen()),
                    const Column(
                      children: [
                        PushButton(icon: Icons.add, isWide: true, width: 20),
                        PushButton(icon: Icons.swap_horiz, isWide: true, width: 20),
                      ],
                    ),
                    const SizedBox(width: 16),
                    const RotaryKnob(size: 80),
                    const SizedBox(width: 16),
                  ],
                ),
                const SizedBox(height: 8),

                // Lower Function Row
                Row(
                  children: [
                    const PushButton(icon: Icons.lock_outline),
                    const PushButton(icon: Icons.stop),
                    const PushButton(label: 'M', activeColor: Color(0xFFFB923C)),
                    const PushButton(label: 'S', activeColor: Color(0xFF38BDF8)),
                    const Spacer(),
                    ...List.generate(8, (i) => const PushButton(isWide: true, width: 50, height: 16)),
                    const Spacer(),
                    const PushButton(isWide: true, width: 30, height: 16),
                  ],
                ),
                const SizedBox(height: 16),

                // Main Section
                Expanded(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // Left Column
                      const SizedBox(
                        width: 80,
                        child: Column(
                          children: [
                            RotaryKnob(size: 34),
                            SizedBox(height: 8),
                            PushButton(label: 'Tap\nTempo', isWide: true, width: 35),
                            PushButton(icon: Icons.timeline, isWide: true, width: 35),
                            PushButton(label: 'Quantize', isWide: true, width: 35),
                            SizedBox(height: 16),
                            PushButton(label: 'Fixed Length', isWide: true, width: 35),
                            PushButton(label: 'Automate', isWide: true, width: 35, activeColor: Color(0xFFEF4444)),
                            SizedBox(height: 16),
                            PushButton(label: 'New', isWide: true, width: 35),
                            PushButton(icon: Icons.fullscreen, isWide: true, width: 35),
                            PushButton(icon: Icons.fiber_manual_record, isWide: true, width: 35, activeColor: Color(0xFFEF4444)),
                            Spacer(),
                            PushButton(icon: Icons.play_arrow, isWide: true, width: 35, activeColor: Color(0xFF22C55E), height: 48),
                          ],
                        ),
                      ),
                      
                      // Touch Strip
                      Container(
                        width: 16,
                        margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F0F0F),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            Positioned(
                              top: 200,
                              child: Container(width: 4, height: 4, decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle)),
                            )
                          ],
                        ),
                      ),
                      
                      // Pad Grid
                      const Expanded(
                        flex: 6,
                        child: PadGrid(),
                      ),
                      const SizedBox(width: 16),
                      
                      // Rate Column
                      const SizedBox(
                        width: 45,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            PushButton(label: '1/32t'), PushButton(label: '1/32'),
                            PushButton(label: '1/16t'), PushButton(label: '1/16'),
                            PushButton(label: '1/8t'),  PushButton(label: '1/8'),
                            PushButton(label: '1/4t'),  PushButton(label: '1/4'),
                          ],
                        ),
                      ),
                      const SizedBox(width: 16),

                      // Right Column
                      const SizedBox(
                        width: 180,
                        child: Column(
                          children: [
                            // D-Pad
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                PushButton(icon: Icons.arrow_drop_up),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                PushButton(icon: Icons.arrow_left),
                                PushButton(icon: Icons.circle, height: 30, width: 30),
                                PushButton(icon: Icons.arrow_right),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                PushButton(icon: Icons.arrow_drop_down),
                              ],
                            ),
                            SizedBox(height: 16),

                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Scale', isWide: true, width: 35),
                                PushButton(label: 'Layout', isWide: true, width: 35),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Repeat', isWide: true, width: 35),
                                PushButton(label: 'Accent', isWide: true, width: 35),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Double\nLoop', isWide: true, width: 35),
                                PushButton(label: 'Duplicate', isWide: true, width: 35),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Convert', isWide: true, width: 35),
                                PushButton(label: 'Delete', isWide: true, width: 35),
                              ],
                            ),
                            SizedBox(height: 16),
                            
                            Text('Octave', style: TextStyle(color: Color(0xFF666666), fontSize: 10)),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Page <', isWide: true, width: 35, height: 30),
                                PushButton(icon: Icons.arrow_drop_up, isWide: true, width: 35, height: 30),
                              ],
                            ),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(icon: Icons.arrow_drop_down, isWide: true, width: 35, height: 30),
                                PushButton(label: 'Page >', isWide: true, width: 35, height: 30),
                              ],
                            ),
                            Text('Octave', style: TextStyle(color: Color(0xFF666666), fontSize: 10)),
                            SizedBox(height: 16),
                            
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                              children: [
                                PushButton(label: 'Shift', isWide: true, width: 35),
                                PushButton(label: 'Select', isWide: true, width: 35),
                              ],
                            ),
                          ],
                        ),
                      )
                    ],
                  ),
                )
              ],
            ),
          ),
        ),
        ),
      ),
    );
  }
}
