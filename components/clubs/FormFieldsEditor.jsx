'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, Trash2 } from 'lucide-react';

export default function FormFieldsEditor({ fields, onAdd, onRemove, onUpdate }) {
    return (
        <div className="space-y-3 border p-4 rounded-md">
            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Label>Champs du formulaire</Label>
                <Button type="button" variant="outline" size="sm" onClick={onAdd}>
                    <Plus className="w-4 h-4 mr-2" /> Ajouter un champ
                </Button>
            </div>

            {fields.map((field) => (
                <div key={field.id} className="flex gap-2 items-start">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 flex-1">
                        <Input
                            placeholder="Nom du champ"
                            value={field.label}
                            onChange={e => onUpdate(field.id, 'label', e.target.value)}
                            required
                        />
                        <Select
                            value={field.type}
                            onValueChange={v => onUpdate(field.id, 'type', v)}
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="text">Texte court</SelectItem>
                                <SelectItem value="textarea">Paragraphe</SelectItem>
                                <SelectItem value="number">Nombre</SelectItem>
                                <SelectItem value="email">Email</SelectItem>
                                <SelectItem value="tel">Téléphone</SelectItem>
                                <SelectItem value="select">Liste déroulante</SelectItem>
                                <SelectItem value="radio">Choix unique (Radio)</SelectItem>
                                <SelectItem value="checkbox">Choix multiples (Cocher)</SelectItem>
                                <SelectItem value="boolean">Case à cocher (Oui/Non)</SelectItem>
                            </SelectContent>
                        </Select>
                        <div className="flex items-center gap-2">
                            <Label className="text-xs">Requis ?</Label>
                            <input
                                type="checkbox"
                                checked={field.required}
                                onChange={e => onUpdate(field.id, 'required', e.target.checked)}
                            />
                        </div>
                        {['select', 'radio', 'checkbox'].includes(field.type) && (
                            <div className="col-span-full space-y-1 mt-1">
                                <Label className="text-xs font-semibold">Options (séparées par des virgules)</Label>
                                <Input
                                    placeholder="Option 1, Option 2, Option 3"
                                    value={field.options || ''}
                                    onChange={e => onUpdate(field.id, 'options', e.target.value)}
                                    className="h-8"
                                />
                            </div>
                        )}
                    </div>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => onRemove(field.id)}
                        disabled={fields.length <= 1}
                    >
                        <Trash2 className="w-4 h-4" />
                    </Button>
                </div>
            ))}
        </div>
    );
}
